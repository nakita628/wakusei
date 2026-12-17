import path from 'node:path'

import { Effect } from 'effect'
import type { OpenAPI } from 'oas-truth'
import { makeSchemaIdentifiers } from 'oas-truth'

import { emit } from '../emit/index.js'
import { unlink } from '../file/index.js'
import {
  makeContract,
  makeContractImplementations,
  makeServerProcedures,
} from '../generator/procedures.js'
import { makeSchemaDeclarations } from '../generator/schemas.js'
import type { ImportEntry } from '../helper/imports.js'
import { withImports } from '../helper/imports.js'
import { makeLibraryImports } from '../helper/library.js'
import type { OperationInfo } from '../helper/operations.js'
import { makeOperationGroups, makeOperations } from '../helper/operations.js'
import { mergeProcedureFile } from '../merge/index.js'
import { carryMovedProcedures, HandlerMergeError, resolveHandlerFiles } from './handler-files.js'
import type { Layout, WakuseiConfig } from './layout.js'
import {
  isSchemasInContract,
  makeLocalSpecifier,
  makeLocalSpecifiers,
  makeSchemasSpecifier,
  makeSchemasSpecifiers,
  makeSiblingSpecifier,
  schemasExportTypes,
} from './layout.js'

function makeContext(openapi: OpenAPI, config: WakuseiConfig) {
  const schemas = openapi.components?.schemas
  return {
    lib: config.schema,
    schemas,
    identifiers: makeSchemaIdentifiers(schemas ?? {}),
    prefix: config.prefix,
  }
}

/** The schema identifiers a module may reference, all imported from `from`. */
function makeSchemaImports(
  identifiers: ReadonlyMap<string, string>,
  from: string,
): readonly ImportEntry[] {
  return [...identifiers.values()]
    .map((identifier) => `${identifier}Schema`)
    .toSorted()
    .map((name) => ({ name, from }))
}

/** The declaration of every `components.schemas` entry, in dependency order. */
function makeSchemaCodes(openapi: OpenAPI, config: WakuseiConfig) {
  return makeSchemaDeclarations(openapi.components?.schemas ?? {}, config.schema, {
    exportTypes: schemasExportTypes(config),
  }).map((declaration) => declaration.code)
}

/**
 * One merged file per resource group and an `index.ts` barrel, whose imports take
 * `extension`. Existing handler bodies
 * survive through `mergeProcedureFile`, and those a procedure has in another existing file are
 * carried into the file of its group (`carryMovedProcedures`). A `.ts` file no group takes is
 * deleted, but for a second file of a group that still holds what could not be carried.
 */
function writeHandlerFiles(
  dir: string,
  groups: ReadonlyMap<string, readonly OperationInfo[]>,
  makeCode: (operations: readonly OperationInfo[]) => string,
  managed: ReadonlySet<string>,
  extension: WakuseiConfig['importExtension'],
) {
  return Effect.gen(function* () {
    const handlerFiles = yield* resolveHandlerFiles(dir, groups)
    const { fileOf, existing } = handlerFiles
    const { codes, kept, conflicts } = carryMovedProcedures(
      handlerFiles,
      new Map(
        [...groups].map(([group, operations]) => {
          const code = makeCode(operations)
          const file = fileOf.get(group)
          const own = file === undefined ? undefined : existing.get(file)
          return [group, own === undefined ? code : mergeProcedureFile(own, code, managed)]
        }),
      ),
      managed,
    )
    if (conflicts.length > 0) {
      yield* new HandlerMergeError({
        message: `cannot carry a handler into the file of its resource without a name it reads changing what it is; rename the import or move the handler by hand, then run again:\n${conflicts.map((conflict) => `  ${conflict}`).join('\n')}`,
      })
    }
    const files = [...groups.keys()].flatMap((group) => {
      const code = codes.get(group)
      return code === undefined ? [] : [{ name: fileOf.get(group) ?? `${group}.ts`, code }]
    })
    yield* Effect.forEach(files, (file) => emit(file.code, path.join(dir, file.name)), {
      discard: true,
    })
    if (files.length > 0) {
      const barrel = files
        .map((file) => path.basename(file.name, '.ts'))
        .toSorted()
        .map((name) => `export*from'${makeSiblingSpecifier(name, extension)}'`)
        .join('\n')
      yield* emit(barrel, path.join(dir, 'index.ts'))
    }
    const expected = new Set([...files.map((file) => file.name), ...kept])
    yield* Effect.forEach(
      [...existing.keys()].filter((file) => !expected.has(file)),
      (file) => unlink(path.join(dir, file)),
      { discard: true },
    )
  })
}

/** Server mode: `@orpc/server` procedures, one handler file per resource. */
export function writeServer(openapi: OpenAPI, config: WakuseiConfig, layout: Layout) {
  const dir = layout.handlersDir
  if (dir === undefined) return Effect.void
  const context = makeContext(openapi, config)
  const from = makeSchemasSpecifier(layout, dir)
  const imports = [
    ...makeLibraryImports(config.schema),
    ...makeSchemaImports(context.identifiers, from),
  ]
  return writeHandlerFiles(
    dir,
    makeOperationGroups(makeOperations(openapi)),
    (operations) => withImports(makeServerProcedures(operations, context), imports),
    makeSchemasSpecifiers(layout, dir),
    config.importExtension,
  )
}

/**
 * Contract mode: the `@orpc/contract` router, and (with `template`) handler stubs implementing
 * it. The router imports the schemas, or follows their declarations when the layout keeps
 * them in the contract.
 */
export function writeContract(openapi: OpenAPI, config: WakuseiConfig, layout: Layout) {
  return Effect.gen(function* () {
    const file = layout.contract
    if (file === undefined) return
    const context = makeContext(openapi, config)
    const operations = makeOperations(openapi)
    const libraryImports = makeLibraryImports(config.schema)
    const contract = makeContract(operations, context)
    if (isSchemasInContract(layout)) {
      const parts = [...makeSchemaCodes(openapi, config), contract].filter((part) => part !== '')
      if (parts.length > 0) {
        yield* emit(withImports(parts.join('\n\n'), libraryImports), file)
      }
    } else if (contract !== '') {
      const from = makeSchemasSpecifier(layout, path.dirname(file))
      const code = withImports(contract, [
        ...libraryImports,
        ...makeSchemaImports(context.identifiers, from),
      ])
      yield* emit(code, file)
    }
    const dir = layout.handlersDir
    if (dir === undefined) return
    yield* writeTemplate(openapi, config, { dir, contract: file, base: layout.base })
  })
}

/**
 * The handler stubs (`template`) implementing the contract written to `contract`, one file
 * per resource in `dir`, merged with the files there. They import the contract relatively, or
 * under `pathAlias` (which stands for `<base>/src`) when it is in there.
 */
export function writeTemplate(
  openapi: OpenAPI,
  config: WakuseiConfig,
  where: { readonly dir: string; readonly contract: string; readonly base: string },
) {
  const { dir, contract, base } = where
  const context = makeContext(openapi, config)
  const imports = [
    ...makeLibraryImports(config.schema),
    { name: 'contract', from: makeLocalSpecifier(base, config, dir, contract) },
  ]
  return writeHandlerFiles(
    dir,
    makeOperationGroups(makeOperations(openapi)),
    (group) => withImports(makeContractImplementations(group, context), imports),
    makeLocalSpecifiers(base, config, dir, contract),
    config.importExtension,
  )
}

/**
 * Single-file mode (`output` is a `.ts` file): the schemas and the router (contract) or
 * the procedures (server) in one module, rewritten on every run.
 */
export function writeSingleFile(openapi: OpenAPI, config: WakuseiConfig, file: string) {
  const context = makeContext(openapi, config)
  const operations = makeOperations(openapi)
  const parts = [
    ...makeSchemaCodes(openapi, config),
    config.mode === 'server'
      ? makeServerProcedures(operations, context)
      : makeContract(operations, context),
  ].filter((part) => part !== '')
  if (parts.length === 0) return Effect.void
  const code = withImports(parts.join('\n\n'), makeLibraryImports(config.schema))
  return emit(code, file)
}

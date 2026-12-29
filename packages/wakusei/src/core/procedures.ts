import path from 'node:path'

import { Effect } from 'effect'
import type { OpenAPI } from 'oas-truth'
import { makeSchemaIdentifiers } from 'oas-truth'

import { emit } from '../emit/index.js'
import { readFile, unlink } from '../file/index.js'
import {
  IMPLEMENTER,
  makeContract,
  makeContractImplementations,
  makeImplementerModule,
  makeServerProcedures,
} from '../generator/procedures.js'
import { makeRetiredSchemaStatements, makeSchemaDeclarations } from '../generator/schemas.js'
import type { ImportEntry } from '../helper/imports.js'
import { withImports } from '../helper/imports.js'
import { makeLibraryImports } from '../helper/library.js'
import type { OperationInfo } from '../helper/operations.js'
import { makeOperationGroups, makeOperations } from '../helper/operations.js'
import { exportedNames, generatedErrorCodes, mergeProcedureFile } from '../merge/index.js'
import { carryMovedProcedures, HandlerMergeError, resolveHandlerFiles } from './handler-files.js'
import type { Layout, WakuseiConfig } from './layout.js'
import {
  isInside,
  isSchemasInContract,
  makeLocalSpecifier,
  makeLocalSpecifiers,
  makeRelativeSpecifier,
  makeRelativeSpecifiers,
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

/**
 * The schemas a module may reference, all imported from `from`: each component and each form a
 * request or a response reads one in (`PetRequestSchema`).
 */
function makeSchemaImports(openapi: OpenAPI, config: WakuseiConfig, from: string) {
  return makeSchemas(openapi, config)
    .map((declaration) => declaration.varName)
    .toSorted()
    .map((name): ImportEntry => ({ name, from }))
}

/** The declarations of every `components.schemas` entry, in dependency order. */
function makeSchemas(openapi: OpenAPI, config: WakuseiConfig) {
  const components = openapi.components ?? {}
  return makeSchemaDeclarations(components.schemas ?? {}, config.schema, {
    exportTypes: schemasExportTypes(config),
    components,
  })
}

/** The declaration of every `components.schemas` entry, in dependency order. */
function makeSchemaCodes(openapi: OpenAPI, config: WakuseiConfig) {
  return makeSchemas(openapi, config).map((declaration) => declaration.code)
}

/**
 * One merged file per resource group and an `index.ts` barrel, whose imports take
 * `extension`. Existing handler bodies
 * survive through `mergeProcedureFile`, and those a procedure has in another existing file are
 * carried into the file of its group (`carryMovedProcedures`). A `.ts` file no group takes is
 * deleted, but for a second file of a group that still holds what could not be carried.
 * `retired` lists the statements the generator wrote before and writes no more. A procedure
 * whose name the code of its file binds otherwise (a helper of that name), or one that
 * cannot be carried, stops the run before it writes a file.
 */
function writeHandlerFiles(
  dir: string,
  groups: ReadonlyMap<string, readonly OperationInfo[]>,
  makeCode: (operations: readonly OperationInfo[]) => string,
  managed: ReadonlySet<string>,
  extension: WakuseiConfig['importExtension'],
  retired: readonly string[] = [],
) {
  return Effect.gen(function* () {
    const handlerFiles = yield* resolveHandlerFiles(dir, groups)
    const { fileOf, existing } = handlerFiles
    const generated = new Map(
      [...groups].map(([group, operations]) => [group, makeCode(operations)] as const),
    )
    const merged = new Map(
      [...generated].map(([group, code]) => {
        const file = fileOf.get(group)
        const own = file === undefined ? undefined : existing.get(file)
        const result =
          own === undefined
            ? { code, conflicts: [] }
            : mergeProcedureFile(own, code, managed, retired)
        return [group, { file: file ?? `${group}.ts`, ...result }] as const
      }),
    )
    const clashes = [...merged.values()].flatMap(({ file, conflicts }) =>
      conflicts.map((name) => `${file}: ${name}`),
    )
    if (clashes.length > 0) {
      yield* new HandlerMergeError({
        message: `cannot write a procedure under a name its handler file already declares for code of its own (a helper, an import); rename that code and what reads it, then run again:\n${clashes.map((clash) => `  ${clash}`).join('\n')}`,
      })
    }
    const { codes, kept, conflicts } = carryMovedProcedures(
      handlerFiles,
      new Map([...merged].map(([group, { code }]) => [group, code] as const)),
      managed,
      retired,
      generatedErrorCodes([...generated.values()]),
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
    ...makeSchemaImports(openapi, config, from),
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
 * Contract mode: the `@orpc/contract` router. It imports the schemas, or follows their
 * declarations when the layout keeps them in the contract.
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
        ...makeSchemaImports(openapi, config, from),
      ])
      yield* emit(code, file)
    }
  })
}

/**
 * Whether the handler stubs share the implementer of `file`, the `index.ts` beside their
 * directory: when it exports `os`, or when there is no such file, which is written then with
 * `export const os = implement(contract)` alone. From then on it is the user's, who writes
 * their own code beside it (a context, middleware, the server), and it is only read: one that
 * exports no `os`, or does not parse, shares none. The template is written after every other
 * output of the run, so a file one of them is written to is there already, and shares none.
 * A file outside `base` is none of the run's (handlers written to `base` itself): it is not
 * read, nor written.
 */
function writeImplementer(
  file: string,
  where: { readonly contract: string; readonly base: string; readonly config: WakuseiConfig },
) {
  return Effect.gen(function* () {
    const { contract, base, config } = where
    if (!isInside(base, file)) return false
    const code = yield* readFile(file)
    if (code !== null) return exportedNames(code)?.has('os') === true
    const imports = [
      ...makeLibraryImports(config.schema),
      { name: 'contract', from: makeLocalSpecifier(base, config, path.dirname(file), contract) },
    ]
    yield* emit(withImports(makeImplementerModule(), imports), file)
    return true
  })
}

/**
 * The handler stubs (`template`) implementing the contract written to `contract`, one file
 * per resource in `dir`, merged with the files there. They start from the `os` of the
 * `index.ts` beside `dir` (`src/index.ts` for `src/handlers`, see {@link writeImplementer}),
 * which they import relatively. When it shares none, each starts from one of its own,
 * `implement` of the contract, which it imports relatively, or under `pathAlias` (which stands
 * for `<base>/src`) when it is in there. A handler file written with an `os` of its own takes
 * the one of `index.ts` once there is one, unless the user changed it
 * (`implement(contract).$context<Context>()`).
 */
export function writeTemplate(
  openapi: OpenAPI,
  config: WakuseiConfig,
  where: { readonly dir: string; readonly contract: string; readonly base: string },
) {
  return Effect.gen(function* () {
    const { dir, contract, base } = where
    const context = makeContext(openapi, config)
    const index = path.join(path.dirname(dir), 'index.ts')
    const isShared = yield* writeImplementer(index, { contract, base, config })
    const libraryImports = makeLibraryImports(config.schema)
    const imports = isShared
      ? [
          // `os` is the implementer of `index.ts`, not the builder of `@orpc/server`.
          ...libraryImports.filter((entry) => entry.name !== 'os'),
          { name: 'os', from: makeRelativeSpecifier(dir, index, config.importExtension) },
        ]
      : [
          ...libraryImports,
          { name: 'contract', from: makeLocalSpecifier(base, config, dir, contract) },
        ]
    yield* writeHandlerFiles(
      dir,
      makeOperationGroups(makeOperations(openapi)),
      (group) => withImports(makeContractImplementations(group, context, isShared), imports),
      new Set([
        ...makeLocalSpecifiers(base, config, dir, contract),
        ...(isShared ? makeRelativeSpecifiers(dir, index) : []),
      ]),
      config.importExtension,
      isShared ? [IMPLEMENTER] : [],
    )
  })
}

/**
 * Single-file mode (`output` is a `.ts` file): the schemas and the router (contract) or
 * the procedures (server) in one module. A contract is the generator's alone, and is written
 * again on every run. The procedures of a server hold the user's handlers: they are merged
 * with the file that is there (`mergeProcedureFile`), whose schemas are written again as the
 * document has them, without the statements an earlier version wrote beside them and this one
 * writes no more (`makeRetiredSchemaStatements`). A procedure or a schema whose name the code
 * of the file binds otherwise stops the run before it writes the file.
 */
export function writeSingleFile(openapi: OpenAPI, config: WakuseiConfig, file: string) {
  return Effect.gen(function* () {
    const context = makeContext(openapi, config)
    const operations = makeOperations(openapi)
    const schemas = makeSchemas(openapi, config)
    const parts = [
      ...schemas.map((declaration) => declaration.code),
      config.mode === 'server'
        ? makeServerProcedures(operations, context)
        : makeContract(operations, context),
    ].filter((part) => part !== '')
    if (parts.length === 0) return
    const code = withImports(parts.join('\n\n'), makeLibraryImports(config.schema))
    const existing = config.mode === 'server' ? yield* readFile(file) : null
    const merged =
      existing === null
        ? { code, conflicts: [] }
        : mergeProcedureFile(
            existing,
            code,
            new Set(),
            makeRetiredSchemaStatements(schemas, config.schema),
            true,
          )
    if (merged.conflicts.length > 0) {
      yield* new HandlerMergeError({
        message: `cannot write a procedure or a schema under a name ${file} already declares for code of its own (a helper, an import); rename that code and what reads it, then run again:\n${merged.conflicts.map((name) => `  ${name}`).join('\n')}`,
      })
    }
    yield* emit(merged.code, file)
  })
}

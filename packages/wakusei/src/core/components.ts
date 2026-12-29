import path from 'node:path'

import { Effect } from 'effect'
import type { OpenAPI } from 'oas-truth'
import { makeAdapter } from 'oas-truth'

import { emit } from '../emit/index.js'
import { readFile, rmdirIfEmpty, unlink } from '../file/index.js'
import type { ComponentKind } from '../generator/components.js'
import { makeComponentCode, makeComponentDeclarations } from '../generator/components.js'
import { makeSchemaDeclarations } from '../generator/schemas.js'
import type { ImportEntry } from '../helper/imports.js'
import { withImports } from '../helper/imports.js'
import { makeLibraryImports } from '../helper/library.js'
import { parseSource } from '../helper/syntax.js'
import type { Layout, WakuseiConfig } from './layout.js'
import {
  isSchemasInContract,
  kindExportTypes,
  makeSchemasSpecifier,
  makeSiblingSpecifier,
  schemasExportTypes,
} from './layout.js'

type File = { readonly path: string; readonly code: string }

/** An `index.ts` re-exporting the modules `names`, whose imports take `extension`. */
function makeBarrel(names: readonly string[], extension: WakuseiConfig['importExtension']) {
  return names
    .toSorted()
    .map((name) => `export*from'${makeSiblingSpecifier(name, extension)}'`)
    .join('\n')
}

function writeSplitFiles(
  directory: string,
  declarations: readonly { readonly fileName: string; readonly code: string }[],
  imports: readonly ImportEntry[],
  extension: WakuseiConfig['importExtension'],
): readonly File[] {
  if (declarations.length === 0) return []
  return [
    ...declarations.map((declaration) => ({
      path: path.join(directory, `${declaration.fileName}.ts`),
      code: withImports(declaration.code, imports),
    })),
    {
      path: path.join(directory, 'index.ts'),
      code: makeBarrel(
        declarations.map((declaration) => declaration.fileName),
        extension,
      ),
    },
  ]
}

/**
 * The modules the barrel `code` of `directory` re-exports, as their paths: `export * from
 * './item'` is `item.ts`, with an extension in the specifier or without.
 */
function barrelModules(code: string, directory: string) {
  return parseSource(code).program.body.flatMap((statement) => {
    if (statement.type !== 'ExportAllDeclaration') return []
    const name = /^\.\/([^/]+?)(?:\.[jt]s)?$/u.exec(statement.source.value)?.[1]
    return name === undefined ? [] : [path.join(directory, `${name}.ts`)]
  })
}

/**
 * The modules an earlier run wrote in the split directory `directory`: those its barrel,
 * `index.ts`, re-exports. Read before a run writes over the barrel.
 */
export function readGeneratedModules(directory: string) {
  return Effect.gen(function* () {
    const code = yield* readFile(path.join(directory, 'index.ts'))
    return code === null ? [] : barrelModules(code, directory)
  })
}

/**
 * Removes what an earlier run wrote in the split directory `directory` and the latest did not
 * write again: each module of `previous` (see {@link readGeneratedModules}) not `written`, the
 * barrel when the run wrote none there, and then the directory, when that leaves it empty. A
 * file the barrel did not name is not the generator's, and stays. Answers whether anything
 * was removed.
 */
export function removeStaleModules(
  directory: string,
  previous: readonly string[],
  written: ReadonlySet<string>,
) {
  return Effect.gen(function* () {
    const barrel = path.join(directory, 'index.ts')
    const stale = [
      ...previous.filter((module) => !written.has(module)),
      ...(previous.length > 0 && !written.has(barrel) ? [barrel] : []),
    ]
    yield* Effect.forEach(stale, unlink, { discard: true })
    if (stale.length > 0) yield* rmdirIfEmpty(directory)
    return stale.length > 0
  })
}

/**
 * An `index.ts` re-exporting the component modules, when they are all `.ts` files in
 * one directory that does not already have an `index.ts` of its own. Split directories
 * keep their own barrel and are left out — otherwise `src/schemas` next to
 * `src/parameters.ts` would write `src/index.ts`.
 */
function makeComponentsBarrel(
  modules: readonly string[],
  extension: WakuseiConfig['importExtension'],
): readonly File[] {
  const dir = modules[0] === undefined ? undefined : path.dirname(modules[0])
  if (dir === undefined || modules.length < 2) return []
  const index = path.join(dir, 'index.ts')
  if (
    modules.some(
      (module) => !module.endsWith('.ts') || path.dirname(module) !== dir || module === index,
    )
  ) {
    return []
  }
  return [
    {
      path: index,
      code: makeBarrel(
        modules.map((module) => path.basename(module, '.ts')),
        extension,
      ),
    },
  ]
}

/**
 * `components.schemas` and every other enabled kind through oas-truth's builders.
 * Aggregate: one module holds them all. Individual: the schemas
 * (one module, or one file per schema when split) and one file per kind — or one
 * file per entry when that kind's `split` is on — which import the schemas they
 * reference. Nothing is written when the contract declares the schemas itself.
 */
export function writeComponents(openapi: OpenAPI, config: WakuseiConfig, layout: Layout) {
  if (isSchemasInContract(layout)) return Effect.void
  const components = openapi.components ?? {}
  const adapter = makeAdapter(config.schema)
  const libraryImports = makeLibraryImports(config.schema)
  const declarations = makeSchemaDeclarations(components.schemas ?? {}, config.schema, {
    exportTypes: schemasExportTypes(config),
    // The kinds written beside the schemas, whose constants a schema's type keeps apart from.
    components: Object.fromEntries(
      Object.entries(components).filter(
        ([kind]) => kind === 'schemas' || layout.components.some((target) => target.kind === kind),
      ),
    ),
  })
  const kindOptions = (kind: ComponentKind) => ({
    readonly: config.readonly,
    exportTypes: kindExportTypes(kind, config),
  })

  if (layout.aggregate) {
    const parts = [
      ...declarations.map((declaration) => declaration.code),
      ...layout.components.map((target) =>
        makeComponentCode(target.kind, components, adapter, kindOptions(target.kind)),
      ),
    ].filter((part) => part !== '')
    if (parts.length === 0) return Effect.void
    return emit(withImports(parts.join('\n\n'), libraryImports), layout.schemas.file)
  }

  const schemaFiles: readonly File[] = layout.schemas.split
    ? writeSplitFiles(
        layout.schemas.file,
        declarations,
        [
          ...libraryImports,
          ...declarations.map((peer) => ({
            name: peer.varName,
            from: makeSiblingSpecifier(peer.fileName, config.importExtension),
          })),
        ],
        config.importExtension,
      )
    : declarations.length === 0
      ? []
      : [
          {
            path: layout.schemas.file,
            code: withImports(
              declarations.map((declaration) => declaration.code).join('\n\n'),
              libraryImports,
            ),
          },
        ]
  const splitFiles = layout.components
    .filter((target) => target.split)
    .flatMap((target) => {
      const from = makeSchemasSpecifier(layout, target.file)
      const schemaImports = declarations.map((declaration) => ({
        name: declaration.varName,
        from,
      }))
      return writeSplitFiles(
        target.file,
        makeComponentDeclarations(target.kind, components, adapter, kindOptions(target.kind)),
        [...libraryImports, ...schemaImports],
        config.importExtension,
      )
    })
  // Two kinds configured into one file share it.
  const componentFiles = [
    ...Map.groupBy(
      layout.components.filter((target) => !target.split),
      (target) => target.file,
    ),
  ].flatMap(([file, targets]) => {
    const code = targets
      .map((target) =>
        makeComponentCode(target.kind, components, adapter, kindOptions(target.kind)),
      )
      .filter((part) => part !== '')
      .join('\n\n')
    if (code === '') return []
    const from = makeSchemasSpecifier(layout, path.dirname(file))
    const schemaImports = declarations.map((declaration) => ({ name: declaration.varName, from }))
    return [{ path: file, code: withImports(code, [...libraryImports, ...schemaImports]) }]
  })
  const schemasModule = schemaFiles.length > 0 && !layout.schemas.split ? [layout.schemas.file] : []
  const files = [
    ...schemaFiles,
    ...splitFiles,
    ...componentFiles,
    ...makeComponentsBarrel(
      [...schemasModule, ...componentFiles.map((file) => file.path)],
      config.importExtension,
    ),
  ]
  const splitDirectories = [
    ...(layout.schemas.split ? [layout.schemas.file] : []),
    ...layout.components.filter((target) => target.split).map((target) => target.file),
  ]
  return Effect.gen(function* () {
    const previous = yield* Effect.forEach(splitDirectories, readGeneratedModules)
    // One file at a time, stopping at the first failure.
    yield* Effect.forEach(files, (file) => emit(file.code, file.path), { discard: true })
    // A module of a schema the document no longer has goes; a file of the user's stays.
    const written = new Set(files.map((file) => file.path))
    yield* Effect.forEach(
      splitDirectories,
      (directory, index) => removeStaleModules(directory, previous[index] ?? [], written),
      { discard: true },
    )
  })
}

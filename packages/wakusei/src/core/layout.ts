import path from 'node:path'

import type { FormatConfig } from 'oxfmt'

import type { ComponentKind } from '../generator/components.js'
import { COMPONENT_KINDS } from '../generator/components.js'
import type { SchemaLib } from '../helper/library.js'

type ExportFlag =
  | 'exportSchemas'
  | 'exportSchemasTypes'
  | 'exportResponses'
  | 'exportParameters'
  | 'exportParametersTypes'
  | 'exportHeaders'
  | 'exportHeadersTypes'
  | 'exportExamples'
  | 'exportRequestBodies'
  | 'exportSecuritySchemes'
  | 'exportLinks'
  | 'exportCallbacks'
  | 'exportPathItems'
  | 'exportMediaTypes'
  | 'exportMediaTypesTypes'

/** The config `orpc()` runs from (the shape `parseConfig` returns). */
export type WakuseiConfig = {
  readonly input:
    | `${string}.yaml`
    | `${string}.yml`
    | `${string}.json`
    | `${string}.tsp`
    | `http://${string}`
    | `https://${string}`
  readonly mode: 'server' | 'contract'
  readonly output: string
  readonly schema: SchemaLib
  readonly readonly: boolean
  readonly format?: FormatConfig | undefined
  readonly pathAlias?: string | undefined
  readonly importExtension?: ImportExtension | undefined
  readonly prefix?: string | undefined
  readonly template?: { readonly output?: string | undefined } | undefined
  readonly client?: ClientConfig | undefined
  readonly components?:
    | ({
        readonly output?: string | undefined
        readonly package?: string | undefined
        readonly schemas?: ComponentTarget | undefined
      } & {
        readonly [K in ComponentKind]?: ComponentTarget | undefined
      })
    | undefined
} & { readonly [K in ExportFlag]: boolean }

/** The extension a generated module writes on its imports of another (see {@link toSpecifier}). */
type ImportExtension = '.js' | '.ts'

/** How a generated module names another of the same package: under `pathAlias`, with `importExtension`. */
export type ModuleSpelling = Pick<WakuseiConfig, 'pathAlias' | 'importExtension'>

/** Where the client reads its base URL from: the origin of the page, or the environment. */
export type BaseUrl =
  | string
  | {
      readonly env: string
      readonly source?: 'import.meta.env' | 'process.env' | undefined
      readonly import?: string | undefined
      readonly name?: string | undefined
    }

/** `client`, contract mode alone. */
export type ClientConfig = {
  readonly output?: string | undefined
  readonly baseUrl: BaseUrl
  readonly credentials?: 'include' | 'same-origin' | 'omit' | undefined
  readonly import?: string | undefined
  /** Also export `orpc`, the TanStack Query utils of the client. */
  readonly 'tanstack-query'?: boolean | undefined
}

/** One per-type `components.*` target after the config is written. */
type ComponentTarget = {
  readonly output: string
  readonly split?: boolean | undefined
  readonly exportTypes?: boolean | undefined
  /** `components.schemas` alone: the package it is written into. */
  readonly package?: string | undefined
}

export type Layout = {
  /** The absolute base directory every relative output resolves against. */
  readonly base: string
  readonly pathAlias: string | undefined
  readonly importExtension: ImportExtension | undefined
  /**
   * The module holding every component schema; a directory with `index.ts` when split.
   * `package` is the name the generated files of other packages import it by.
   */
  readonly schemas: {
    readonly file: string
    readonly split: boolean
    readonly package: string | undefined
  }
  /** Whether the kinds below live in the schemas module itself. */
  readonly aggregate: boolean
  /** The Components kinds the config turns on, each with its file or split directory. */
  readonly components: readonly {
    readonly kind: ComponentKind
    readonly split: boolean
    readonly file: string
  }[]
  /** `@orpc/server` procedures (server) or `implement(contract)` stubs (contract + template). */
  readonly handlersDir: string | undefined
  /** The `@orpc/contract` router (contract mode). */
  readonly contract: string | undefined
  /**
   * The package each directory generated files are written into belongs to: the directory
   * of the nearest `package.json` above it. Empty until `resolvePackageRoots` fills it, and
   * a directory it does not list is in the package of the schemas.
   */
  readonly packageRoots: ReadonlyMap<string, string | undefined>
}

const EXPORT_FLAGS: { readonly [K in ComponentKind]: ExportFlag } = {
  responses: 'exportResponses',
  parameters: 'exportParameters',
  headers: 'exportHeaders',
  examples: 'exportExamples',
  requestBodies: 'exportRequestBodies',
  securitySchemes: 'exportSecuritySchemes',
  links: 'exportLinks',
  callbacks: 'exportCallbacks',
  pathItems: 'exportPathItems',
  mediaTypes: 'exportMediaTypes',
}

const DEFAULT_FILES: { readonly [K in ComponentKind]: string } = {
  responses: 'src/components/responses.ts',
  parameters: 'src/components/parameters.ts',
  headers: 'src/components/headers.ts',
  examples: 'src/components/examples.ts',
  requestBodies: 'src/components/request-bodies.ts',
  securitySchemes: 'src/components/security-schemes.ts',
  links: 'src/components/links.ts',
  callbacks: 'src/components/callbacks.ts',
  pathItems: 'src/components/path-items.ts',
  mediaTypes: 'src/components/media-types.ts',
}

function toFile(output: string) {
  return output.endsWith('.ts') ? output : path.join(output, 'index.ts')
}

/**
 * Two component layouts. Aggregate: without per-kind config, flags or a kind's
 * `split`, the schemas and every flagged kind share one module — `components.output`,
 * `components.schemas.output`, or `src/components/index.ts`. Individual: otherwise the
 * schemas get their own module (default `src/components/schemas.ts`) and each kind
 * that is flagged or configured gets its file (default `src/components/<kind>.ts`) —
 * or a directory, when that kind's `split` is on.
 *
 * Contract mode without `components` and without a flagged kind writes no components module:
 * the schemas are declared in the contract, which is then the module of the schemas.
 */
export function resolveLayout(config: WakuseiConfig): Layout {
  const base = path.resolve(process.cwd(), config.output)
  const components = config.components
  const enabled = COMPONENT_KINDS.filter(
    (kind) => config[EXPORT_FLAGS[kind]] || components?.[kind] !== undefined,
  )
  const split = components?.schemas?.split === true
  const aggregate = components?.output !== undefined || (!split && enabled.length === 0)
  const schemasOutput = components?.output ?? components?.schemas?.output
  const contract = config.mode === 'contract' ? path.resolve(base, 'src/contract.ts') : undefined
  const schemas = path.resolve(
    base,
    aggregate
      ? toFile(
          schemasOutput ??
            (contract !== undefined && components === undefined
              ? contract
              : 'src/components/index.ts'),
        )
      : split
        ? (schemasOutput ?? 'src/components/schemas')
        : toFile(schemasOutput ?? 'src/components/schemas.ts'),
  )
  const handlersDir =
    config.mode === 'server'
      ? 'src/handlers'
      : config.template === undefined
        ? undefined
        : (config.template.output ?? 'src/handlers')
  return {
    base,
    pathAlias: config.pathAlias,
    importExtension: config.importExtension,
    schemas: {
      file: schemas,
      split,
      package: aggregate ? components?.package : components?.schemas?.package,
    },
    aggregate,
    components: enabled.map((kind) => {
      const target = components?.[kind]
      const splitKind = target?.split === true
      return {
        kind,
        split: splitKind,
        file: aggregate
          ? schemas
          : path.resolve(
              base,
              // A split kind is configured, and a configured kind names its `output`.
              splitKind ? target.output : toFile(target?.output ?? DEFAULT_FILES[kind]),
            ),
      }
    }),
    handlersDir: handlersDir === undefined ? undefined : path.resolve(base, handlersDir),
    contract,
    packageRoots: new Map(),
  }
}

/** Whether the schemas are declared in the contract itself, with no module of their own. */
export function isSchemasInContract(layout: Layout) {
  return layout.contract !== undefined && layout.schemas.file === layout.contract
}

/** The directory a schemas import is written from, for a component target. */
function componentDirectory(target: { readonly file: string; readonly split: boolean }) {
  return target.split ? target.file : path.dirname(target.file)
}

/**
 * Every directory a generated file that imports the schemas is written into: each
 * component kind beside them, and the server handlers or the contract. The handler stubs of a
 * contract import the contract alone, so their directory is not one.
 */
export function schemasImporters(layout: Layout) {
  const procedures =
    layout.contract === undefined ? layout.handlersDir : path.dirname(layout.contract)
  return [
    ...(layout.aggregate ? [] : layout.components.map(componentDirectory)),
    ...(procedures === undefined ? [] : [procedures]),
  ]
}

/** The directory the schemas are written into. */
export function schemasDirectory(layout: Layout) {
  return componentDirectory(layout.schemas)
}

/** Whether a directory is the package of the schemas, as far as `packageRoots` knows. */
function isSchemasPackage(layout: Layout, fromDir: string) {
  const roots = layout.packageRoots
  const own = roots.get(schemasDirectory(layout))
  return !roots.has(fromDir) || roots.get(fromDir) === own
}

/** `export type` for a kind: the top-level `export*Types` flag or `components.<kind>.exportTypes`. */
export function kindExportTypes(kind: ComponentKind, config: WakuseiConfig) {
  const perKind = config.components?.[kind]?.exportTypes === true
  if (kind === 'parameters') return perKind || config.exportParametersTypes
  if (kind === 'headers') return perKind || config.exportHeadersTypes
  if (kind === 'mediaTypes') return perKind || config.exportMediaTypesTypes
  return perKind
}

/** `export type` next to each `components.schemas` declaration. */
export function schemasExportTypes(config: WakuseiConfig) {
  return config.exportSchemasTypes || config.components?.schemas?.exportTypes === true
}

/**
 * A path as a module specifier, with POSIX separators. Without `extension`, as a bundler
 * reads it: no `.ts` and no trailing `index`. With one, as NodeNext and Node's type stripping
 * read it: the file keeps its name and takes `extension` (`components/index.js`).
 */
function toSpecifier(file: string, extension: ImportExtension | undefined) {
  const posix = file.replaceAll('\\', '/')
  if (extension !== undefined) return posix.replace(/\.ts$/u, extension)
  return posix.replace(/\.ts$/u, '').replace(/(?:^|\/)index$/u, '')
}

/** The specifier of the module `name` beside the one importing it: `./name`, with `extension`. */
export function makeSiblingSpecifier(name: string, extension: ImportExtension | undefined) {
  return extension === undefined ? `./${name}` : `./${name}${extension}`
}

/** A relative specifier from `fromDir` to `file`, with `extension` (see {@link toSpecifier}). */
export function makeRelativeSpecifier(fromDir: string, file: string, extension?: ImportExtension) {
  const rel = toSpecifier(path.relative(fromDir, file), extension)
  if (rel === '') return '.'
  return rel.startsWith('.') ? rel : `./${rel}`
}

/** Whether `file` sits under `dir`. */
export function isInside(dir: string, file: string) {
  const rel = path.relative(dir, file)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * The package a module in `fromDir` imports the schemas by, when they are written into another
 * one, and otherwise the file they are imported from. `resolvePackageRoots` has seen to it
 * that another package names its `package`.
 */
function makeSchemasSource(layout: Layout, fromDir: string) {
  if (!isSchemasPackage(layout, fromDir) && layout.schemas.package !== undefined) {
    return { package: layout.schemas.package }
  }
  return {
    file: layout.schemas.split ? path.join(layout.schemas.file, 'index.ts') : layout.schemas.file,
  }
}

/**
 * The specifier a module in `fromDir` imports the schemas with: by `package` from another
 * package, under the path alias (which stands for `<output>/src`) when the schemas are in
 * there, and relatively otherwise.
 */
export function makeSchemasSpecifier(layout: Layout, fromDir: string) {
  const source = makeSchemasSource(layout, fromDir)
  return 'package' in source
    ? source.package
    : makeLocalSpecifier(layout.base, layout, fromDir, source.file)
}

/**
 * The specifiers a module in `fromDir` may import the schemas with: `package`, or the ones
 * {@link makeLocalSpecifiers} gives.
 */
export function makeSchemasSpecifiers(layout: Layout, fromDir: string): ReadonlySet<string> {
  const source = makeSchemasSource(layout, fromDir)
  return 'package' in source
    ? new Set([source.package])
    : makeLocalSpecifiers(layout.base, layout, fromDir, source.file)
}

/**
 * The specifier a module in `fromDir` imports `file` of the same package with: under the
 * path alias (which stands for `<base>/src`) when `file` is in there, relatively otherwise,
 * with the import extension, when there is one.
 */
export function makeLocalSpecifier(
  base: string,
  spelling: ModuleSpelling,
  fromDir: string,
  file: string,
) {
  const src = path.join(base, 'src')
  if (spelling.pathAlias !== undefined && isInside(src, file)) {
    const alias = spelling.pathAlias.replace(/\/$/u, '')
    const rel = toSpecifier(path.relative(src, file), spelling.importExtension)
    return rel === '' ? alias : `${alias}/${rel}`
  }
  return makeRelativeSpecifier(fromDir, file, spelling.importExtension)
}

/** The import extensions a module written before may spell its imports with. */
const IMPORT_EXTENSIONS = [undefined, '.js', '.ts'] as const

/**
 * The relative specifiers a module in `fromDir` may import `file` with: with each import
 * extension, and with none (see {@link makeRelativeSpecifier}).
 */
export function makeRelativeSpecifiers(fromDir: string, file: string): ReadonlySet<string> {
  return new Set(
    IMPORT_EXTENSIONS.map((extension) => makeRelativeSpecifier(fromDir, file, extension)),
  )
}

/**
 * The specifiers a module in `fromDir` may import `file` of the same package with: the one
 * {@link makeLocalSpecifier} gives first, then those a module written under another setting
 * holds: the relative one, from before `pathAlias` was set, and each with another import
 * extension or none.
 */
export function makeLocalSpecifiers(
  base: string,
  spelling: ModuleSpelling,
  fromDir: string,
  file: string,
): ReadonlySet<string> {
  return new Set([
    makeLocalSpecifier(base, spelling, fromDir, file),
    ...IMPORT_EXTENSIONS.flatMap((importExtension) => [
      makeLocalSpecifier(base, { pathAlias: spelling.pathAlias, importExtension }, fromDir, file),
      makeRelativeSpecifier(fromDir, file, importExtension),
    ]),
  ])
}

import type {
  BlockStatement,
  CallExpression,
  ExportNamedDeclaration,
  FunctionBody,
  ImportDeclaration,
  Node,
  Program,
} from 'oxc-parser'

import { descendantsWhere, parseSource, textOf, walk } from '../helper/syntax.js'

/**
 * The chain calls the generator writes; a `.use()` is re-inserted before the one it preceded.
 * The route is `.meta(openapi(...))`; `.route(...)` is what a file written for oRPC 1 has.
 */
const GENERATED_METHODS: ReadonlySet<string> = new Set([
  'route',
  'meta',
  'input',
  'output',
  'handler',
])

/** The call that declares the route, in a generated chain or in a file written for oRPC 1. */
const ROUTE_METHODS: ReadonlySet<string> = new Set(['route', 'meta'])

/** Packages whose imports the generator always owns. */
const GENERATED_PACKAGES = ['@orpc/server', '@orpc/contract', 'zod', 'valibot', 'arktype']

/**
 * A parsed file. The tree is read for positions and names only; every piece of text that is
 * kept or moved is sliced from `code`, so comments and formatting survive a merge.
 */
type Source = {
  readonly code: string
  readonly program: Program
  readonly errors: readonly string[]
}

/** `export const name = …`, with the chain calls under it in walk order. */
type Procedure = {
  readonly name: string
  readonly statement: ExportNamedDeclaration
  readonly calls: readonly ChainCall[]
}

/**
 * A call under a procedure. `method` is the name of a `.method(...)` call; `next` is the
 * generated call a `.use(...)` precedes — `a.use(x).route(...)` → `route`.
 */
type ChainCall = {
  readonly call: CallExpression
  readonly method: string | undefined
  readonly next: string
}

type Customization = {
  readonly handlerBody: string
  /** `.use(...)` calls, each with the generated call it stood before. */
  readonly useNodes: readonly { readonly text: string; readonly beforeMethod: string }[]
  /** Whatever follows `.handler(...)` (`.callable()`, `.actionable()`, …). */
  readonly postHandler: string
}

function parse(code: string): Source {
  return { code, ...parseSource(code) }
}

/** The name of the method `node` calls, for a `.name(...)` call. */
function methodOf(node: Node | undefined) {
  return node?.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.property.type === 'Identifier'
    ? node.callee.property.name
    : undefined
}

function memberName(node: Node | undefined) {
  return node?.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier'
    ? node.property.name
    : undefined
}

/**
 * The generated call a `.use(...)` precedes: the call made on its result, or, for one
 * `.use()` after another, the call made on that one's.
 */
function nextGeneratedMethod(ancestors: readonly Node[]) {
  const parent = memberName(ancestors.at(-1))
  if (ancestors.at(-2)?.type !== 'CallExpression' || parent === undefined) return 'route'
  if (GENERATED_METHODS.has(parent)) return parent
  const outer = memberName(ancestors.at(-3))
  return outer !== undefined && GENERATED_METHODS.has(outer) ? outer : 'route'
}

function chainCalls(node: Node): readonly ChainCall[] {
  const calls: ChainCall[] = []
  walk(node, (candidate, ancestors) => {
    if (candidate.type !== 'CallExpression') return
    const method = methodOf(candidate)
    calls.push({
      call: candidate,
      method,
      next: method === 'use' ? nextGeneratedMethod(ancestors) : 'route',
    })
  })
  return calls
}

/** The procedure a top-level statement declares, when it is `export const name = …`. */
function procedureOf(statement: Program['body'][number]): Procedure | undefined {
  if (
    statement.type !== 'ExportNamedDeclaration' ||
    statement.declaration?.type !== 'VariableDeclaration'
  ) {
    return undefined
  }
  const declarator = statement.declaration.declarations[0]
  if (declarator?.id.type !== 'Identifier') return undefined
  return { name: declarator.id.name, statement, calls: chainCalls(declarator) }
}

function procedures(source: Source): readonly Procedure[] {
  return source.program.body.flatMap((statement) => procedureOf(statement) ?? [])
}

function findCall(procedure: Procedure, method: string) {
  return procedure.calls.find((entry) => entry.method === method)?.call
}

function handlerBodyOf(
  call: CallExpression | undefined,
): BlockStatement | FunctionBody | undefined {
  const arg = call?.arguments[0]
  if (arg?.type === 'ArrowFunctionExpression') {
    return arg.body.type === 'BlockStatement' ? arg.body : undefined
  }
  return arg?.type === 'FunctionExpression' ? (arg.body ?? undefined) : undefined
}

function isStubBody(body: string) {
  return body.replaceAll(/\s/gu, '') === '{}'
}

function extractCustomization(source: Source, procedure: Procedure): Customization {
  const { code } = source
  const handlerCall = findCall(procedure, 'handler')
  const useNodes = procedure.calls
    .filter((entry) => entry.method === 'use')
    .map((entry) => ({
      text: `.use(${entry.call.arguments.map((arg) => textOf(code, arg)).join(', ')})`,
      beforeMethod: entry.next,
    }))
  const postHandler =
    handlerCall === undefined ? '' : code.slice(handlerCall.end, procedure.statement.end).trimEnd()
  const body = handlerBodyOf(handlerCall)
  return {
    handlerBody: body === undefined ? '{}' : textOf(code, body),
    useNodes,
    postHandler,
  }
}

function hasUserCode(custom: Customization) {
  return !isStubBody(custom.handlerBody) || custom.useNodes.length > 0 || custom.postHandler !== ''
}

/** Re-applies the user's `.use()` calls, handler body and post-handler calls to a generated statement. */
function mergeChain(source: Source, procedure: Procedure, custom: Customization) {
  const { start } = procedure.statement
  const useInsertions = custom.useNodes.flatMap((useNode) => {
    // A `.use()` that stood before `.route()` in a file written for oRPC 1 keeps its place
    // before `.meta()`.
    const before =
      findCall(procedure, useNode.beforeMethod) ??
      (ROUTE_METHODS.has(useNode.beforeMethod)
        ? procedure.calls.find(
            (entry) => entry.method !== undefined && ROUTE_METHODS.has(entry.method),
          )?.call
        : undefined)
    const callee = before?.callee
    if (callee?.type !== 'MemberExpression' || callee.computed) return []
    const pos = callee.property.start - 1 - start
    return [{ start: pos, end: pos, insert: useNode.text }]
  })
  const body = isStubBody(custom.handlerBody)
    ? undefined
    : handlerBodyOf(findCall(procedure, 'handler'))
  const replacements = [
    ...useInsertions,
    ...(body === undefined
      ? []
      : [{ start: body.start - start, end: body.end - start, insert: custom.handlerBody }]),
  ].toSorted((a, b) => b.start - a.start)
  const merged = replacements.reduce(
    (text, rep) => `${text.slice(0, rep.start)}${rep.insert}${text.slice(rep.end)}`,
    textOf(source.code, procedure.statement),
  )
  return `${merged}${custom.postHandler}`
}

function importsOf(source: Source) {
  return source.program.body.filter(
    (statement): statement is ImportDeclaration => statement.type === 'ImportDeclaration',
  )
}

function importText(code: string, decl: ImportDeclaration) {
  const text = textOf(code, decl)
  return text.endsWith(';') ? text.slice(0, -1) : text
}

/** The generated imports, then every existing import the generator does not own. */
function mergeImports(existing: Source, generated: Source, managed: ReadonlySet<string>) {
  const generatedImports = importsOf(generated)
  const generatedSpecifiers = new Set(
    generatedImports.map((declaration) => declaration.source.value),
  )
  const isOwned = (specifier: string) =>
    managed.has(specifier) ||
    generatedSpecifiers.has(specifier) ||
    GENERATED_PACKAGES.some((pkg) => specifier === pkg || specifier.startsWith(`${pkg}/`))
  const userImports = importsOf(existing).filter((decl) => !isOwned(decl.source.value))
  return [
    ...generatedImports.map((decl) => importText(generated.code, decl)),
    ...userImports.map((decl) => importText(existing.code, decl)),
  ].join('\n')
}

/**
 * Regenerates a procedure file while keeping what the user wrote: handler bodies,
 * `.use()` middleware in its position, calls after `.handler(...)`, and imports from
 * modules the generator does not own (`managed` lists the project modules it does).
 * Procedures the spec no longer has are dropped; new ones arrive as stubs.
 *
 * An existing file that does not parse has an empty tree, in which every procedure looks
 * missing: merging would write the stubs over the edit that broke it. It is returned as it
 * is instead, and the merge is taken up on the first run after it parses again.
 */
export function mergeProcedureFile(
  existing: string,
  generated: string,
  managed: ReadonlySet<string> = new Set(),
) {
  const existingFile = parse(existing)
  if (existingFile.errors.length > 0) return existing
  const customizations = new Map(
    procedures(existingFile).map((procedure) => [
      procedure.name,
      extractCustomization(existingFile, procedure),
    ]),
  )
  if (customizations.size === 0) return generated
  const generatedFile = parse(generated)
  const sections = procedures(generatedFile).flatMap((procedure) => {
    if (findCall(procedure, 'handler') === undefined) return []
    const custom = customizations.get(procedure.name)
    return [
      custom !== undefined && hasUserCode(custom)
        ? mergeChain(generatedFile, procedure, custom)
        : textOf(generated, procedure.statement),
    ]
  })
  // Statements that are not exported procedures (`const os=implement(contract)`) are the
  // generator's own and come back as generated.
  const preamble = generatedFile.program.body
    .filter(
      (statement) =>
        statement.type !== 'ImportDeclaration' &&
        !(
          statement.type === 'ExportNamedDeclaration' &&
          statement.declaration?.type === 'VariableDeclaration'
        ),
    )
    .map((statement) => textOf(generated, statement))
  const imports = mergeImports(existingFile, generatedFile, managed)
  return `${[imports, ...preamble, ...sections].filter((part) => part !== '').join('\n\n')}\n`
}

/** The procedures a handler file exports, by name; `undefined` for a file that does not parse. */
export function procedureNames(code: string): ReadonlySet<string> | undefined {
  const source = parse(code)
  if (source.errors.length > 0) return undefined
  return new Set(procedures(source).map((procedure) => procedure.name))
}

/** Every identifier name in `code`. */
function identifierNames(code: string) {
  return new Set(
    descendantsWhere(
      parseSource(code).program,
      (node): node is Node & { readonly name: string } => node.type === 'Identifier',
    ).map((node) => node.name),
  )
}

/** The names the imports of a file bind. */
function importedNames(source: Source) {
  return new Set(
    importsOf(source).flatMap((decl) => decl.specifiers.map((specifier) => specifier.local.name)),
  )
}

/**
 * An import of `source` with only the specifiers that bind one of `names`, or `undefined`
 * when it binds none: `import d, { a, b as c } from 'x'` for `a` and `c` is
 * `import { a, b as c } from 'x'`.
 */
function importOf(source: Source, decl: ImportDeclaration, names: ReadonlySet<string>) {
  const kept = decl.specifiers.filter((specifier) => names.has(specifier.local.name))
  if (kept.length === 0) return undefined
  if (kept.length === decl.specifiers.length) return importText(source.code, decl)
  const named = kept
    .filter((specifier) => specifier.type === 'ImportSpecifier')
    .map((specifier) => textOf(source.code, specifier))
  const clauses = [
    ...kept
      .filter((specifier) => specifier.type !== 'ImportSpecifier')
      .map((specifier) => textOf(source.code, specifier)),
    ...(named.length > 0 ? [`{${named.join(',')}}`] : []),
  ]
  const kind = decl.importKind === 'type' ? 'import type ' : 'import '
  return `${kind}${clauses.join(',')} from ${textOf(source.code, decl.source)}`
}

/**
 * Carries into `code` what the user wrote in `existingCode` for the procedures `code` still
 * has as stubs (handler body, `.use()` middleware, calls after `.handler(...)`), with the
 * imports they refer to that `code` does not bind yet. A procedure `code` already
 * implements keeps its own. For procedures that moved from another handler file, as the
 * files written before kebab case do: `code` is the file of their resource, merged with its
 * own existing file first. `managed` lists the project modules whose imports the generator owns.
 */
export function mergeProcedureBodies(
  existingCode: string,
  code: string,
  managed: ReadonlySet<string> = new Set(),
) {
  const existingFile = parse(existingCode)
  const file = parse(code)
  if (existingFile.errors.length > 0 || file.errors.length > 0) return code
  const customizations = new Map(
    procedures(existingFile).map((procedure) => [
      procedure.name,
      extractCustomization(existingFile, procedure),
    ]),
  )
  const moved = procedures(file).flatMap((procedure) => {
    const custom = customizations.get(procedure.name)
    if (
      custom === undefined ||
      !hasUserCode(custom) ||
      findCall(procedure, 'handler') === undefined ||
      hasUserCode(extractCustomization(file, procedure))
    ) {
      return []
    }
    return [{ statement: procedure.statement, text: mergeChain(file, procedure, custom) }]
  })
  if (moved.length === 0) return code
  const used = identifierNames(moved.map((entry) => entry.text).join('\n'))
  const bound = importedNames(file)
  const wanted = new Set([...used].filter((name) => !bound.has(name)))
  const isOwned = (specifier: string) =>
    managed.has(specifier) ||
    GENERATED_PACKAGES.some((pkg) => specifier === pkg || specifier.startsWith(`${pkg}/`))
  const imports = importsOf(existingFile)
    .filter((decl) => !isOwned(decl.source.value))
    .flatMap((decl) => importOf(existingFile, decl, wanted) ?? [])
  const body = moved
    .toSorted((a, b) => b.statement.start - a.statement.start)
    .reduce(
      (text, entry) =>
        `${text.slice(0, entry.statement.start)}${entry.text}${text.slice(entry.statement.end)}`,
      code,
    )
  if (imports.length === 0) return body
  const end = importsOf(file).at(-1)?.end
  return end === undefined
    ? `${imports.join('\n')}\n\n${body}`
    : `${body.slice(0, end)}\n${imports.join('\n')}${body.slice(end)}`
}

/** A statement as it reads whatever its formatting: its text without whitespace and `;`. */
function statementKey(source: Source, statement: Program['body'][number]) {
  return textOf(source.code, statement).replaceAll(/[\s;]/gu, '')
}

function isSameCustomization(a: Customization, b: Customization) {
  return (
    a.handlerBody === b.handlerBody &&
    a.postHandler === b.postHandler &&
    a.useNodes.length === b.useNodes.length &&
    a.useNodes.every(
      (node, index) =>
        node.text === b.useNodes[index]?.text &&
        node.beforeMethod === b.useNodes[index].beforeMethod,
    )
  )
}

/**
 * Whether nothing of `existingCode` is lost once it is deleted: it parses, it holds nothing
 * but imports, procedures and what the generator writes beside them in `codes`
 * (`const os = implement(contract)`), and what the user wrote for each procedure is in one
 * of `codes` (carried there by {@link mergeProcedureBodies}). A stub is no one's code. Any
 * other statement (a helper, a constant) is the user's and cannot be carried, and neither
 * can an implementation of a procedure that `codes` implement otherwise.
 */
export function isCarriedWhole(existingCode: string, codes: readonly string[]) {
  const existingFile = parse(existingCode)
  if (existingFile.errors.length > 0) return false
  const files = codes.map(parse)
  const held = new Map(
    files.flatMap((file) =>
      procedures(file).map(
        (procedure) => [procedure.name, extractCustomization(file, procedure)] as const,
      ),
    ),
  )
  const generated = new Set(
    files.flatMap((file) =>
      file.program.body
        .filter(
          (statement) =>
            statement.type !== 'ImportDeclaration' && procedureOf(statement) === undefined,
        )
        .map((statement) => statementKey(file, statement)),
    ),
  )
  return existingFile.program.body.every((statement) => {
    if (statement.type === 'ImportDeclaration') return true
    if (generated.has(statementKey(existingFile, statement))) return true
    const procedure = procedureOf(statement)
    if (procedure === undefined || findCall(procedure, 'handler') === undefined) return false
    const custom = extractCustomization(existingFile, procedure)
    if (!hasUserCode(custom)) return true
    const carried = held.get(procedure.name)
    return carried !== undefined && isSameCustomization(custom, carried)
  })
}

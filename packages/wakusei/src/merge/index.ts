import type {
  CallExpression,
  ExportNamedDeclaration,
  ImportDeclaration,
  Node,
  Program,
} from 'oxc-parser'

import { descendantsWhere, parseSource, textOf } from '../helper/syntax.js'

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

/**
 * The generated calls in the order the generator writes them, the route standing for
 * `.meta()` and `.route()` alike: a `.use()` whose call is gone goes before the next one there is.
 */
const GENERATED_ORDER = ['meta', 'input', 'output', 'handler'] as const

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

/** `export const name = …`, with the calls of its chain from the root out. */
type Procedure = {
  readonly name: string
  readonly statement: ExportNamedDeclaration
  readonly calls: readonly ChainCall[]
}

/**
 * A call of a procedure's chain. `method` is the name of a `.method(...)` call; `next` is the
 * first generated call after it — `a.use(x).route(...)` → `route` —, `undefined` for one after
 * the last.
 */
type ChainCall = {
  readonly call: CallExpression
  readonly method: string | undefined
  readonly next: string | undefined
}

/** What `.handler(...)` is called with, when it is more than the stub the generator writes. */
type Handler = {
  /** The whole argument as written: `async ({ input, context }) => { … }`, `myHandler`. */
  readonly text: string
  /**
   * The body alone (a block or an expression), for an async arrow function that takes what
   * a stub takes, `()` or `({ input })`: that much is the generator's, and is written again
   * so that it follows the document. Any other argument is kept whole.
   */
  readonly body: string | undefined
}

type Customization = {
  /** `undefined` for the stub the generator writes, which is no one's code. */
  readonly handler: Handler | undefined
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

/**
 * The calls on the spine of a chain, from its root out: `os.meta(…).use(…).handler(…)` is
 * `meta`, `use`, `handler`. The spine goes down through each callee and the object of each
 * member, so a call inside an argument (`x.use()` in a handler body) is none of the chain's.
 */
function spineCalls(node: Node | null | undefined): readonly CallExpression[] {
  if (node === null || node === undefined) return []
  if (node.type === 'CallExpression') return [...spineCalls(node.callee), node]
  if (node.type === 'MemberExpression') return spineCalls(node.object)
  // `chain as X`, `chain satisfies X` and `chain!` hold the chain itself.
  if (
    node.type === 'TSAsExpression' ||
    node.type === 'TSSatisfiesExpression' ||
    node.type === 'TSNonNullExpression'
  ) {
    return spineCalls(node.expression)
  }
  return []
}

/** The calls of a chain from its root out, each with the first generated call after it. */
function chainCalls(node: Node | null | undefined): readonly ChainCall[] {
  const calls = spineCalls(node)
  return calls.map((call, index) => ({
    call,
    method: methodOf(call),
    next: calls
      .slice(index + 1)
      .map(methodOf)
      .find((method) => method !== undefined && GENERATED_METHODS.has(method)),
  }))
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
  return { name: declarator.id.name, statement, calls: chainCalls(declarator.init) }
}

function procedures(source: Source): readonly Procedure[] {
  return source.program.body.flatMap((statement) => procedureOf(statement) ?? [])
}

/** The text of the property `name` of an object literal, when it is a string literal. */
function stringProperty(object: Node, name: string) {
  if (object.type !== 'ObjectExpression') return undefined
  const value = object.properties.flatMap((property) => {
    if (property.type !== 'Property' || property.computed) return []
    const key =
      property.key.type === 'Identifier'
        ? property.key.name
        : property.key.type === 'Literal'
          ? property.key.value
          : undefined
    return key === name && property.value.type === 'Literal' ? [property.value.value] : []
  })[0]
  return typeof value === 'string' ? value : undefined
}

/**
 * The route a procedure declares, as `GET /pets/{id}`: read from `.meta(openapi({...}))`, or
 * from the `.route({...})` of a file written for oRPC 1. `undefined` when the chain declares
 * none, as in a handler file that implements a contract (`os.getPets.handler(...)`).
 */
function routeOf(procedure: Procedure) {
  return procedure.calls.flatMap((entry) => {
    if (entry.method === undefined || !ROUTE_METHODS.has(entry.method)) return []
    const arg = entry.call.arguments[0]
    const object = arg?.type === 'CallExpression' ? arg.arguments[0] : arg
    if (object === undefined) return []
    const method = stringProperty(object, 'method')
    const path = stringProperty(object, 'path')
    return method === undefined || path === undefined ? [] : [`${method.toUpperCase()} ${path}`]
  })[0]
}

/**
 * The procedure of `existing` each of `generated` continues, by the name of the generated
 * one. A procedure is first the one that declares the same route: a name is handed out among
 * the paths that spell it (`makeUniqueNames`), so it moves to another operation when the
 * document loses the path that held it, and the handler written under it must not move with
 * it. A procedure whose route no existing one declares (a contract implementation, which
 * declares none; a path that was renamed; a new prefix) is the one of the same name, unless
 * that one already went to the procedure of its own route.
 */
function matchProcedures(existing: readonly Procedure[], generated: readonly Procedure[]) {
  // Reversed, so that of two procedures declaring one route the first is kept.
  const byRoute = new Map(
    existing.toReversed().flatMap((procedure) => {
      const route = routeOf(procedure)
      return route === undefined ? [] : [[route, procedure] as const]
    }),
  )
  const byName = new Map(existing.map((procedure) => [procedure.name, procedure] as const))
  const routed = new Map(
    generated.flatMap((procedure) => {
      const route = routeOf(procedure)
      const match = route === undefined ? undefined : byRoute.get(route)
      return match === undefined ? [] : [[procedure.name, match] as const]
    }),
  )
  const claimed = new Set(routed.values())
  return new Map(
    generated.flatMap((procedure) => {
      const named = byName.get(procedure.name)
      const match =
        routed.get(procedure.name) ??
        (named === undefined || claimed.has(named) ? undefined : named)
      return match === undefined ? [] : [[procedure.name, match] as const]
    }),
  )
}

function findCall(procedure: Procedure, method: string) {
  return procedure.calls.find((entry) => entry.method === method)?.call
}

/** Where the arguments of a call start and end, or `undefined` for a call without any. */
function argumentsSpan(call: CallExpression | undefined) {
  const first = call?.arguments.at(0)
  const last = call?.arguments.at(-1)
  return first === undefined || last === undefined
    ? undefined
    : { start: first.start, end: last.end }
}

/**
 * Whether `.handler(...)` still holds the stub the generator writes: one function whose
 * body is an empty block. An expression body (`async () => read()`), a reference to a
 * function (`myHandler`) and a block with as much as a comment in it are the user's.
 */
function isStubHandler(code: string, call: CallExpression) {
  if (call.arguments.length !== 1) return call.arguments.length === 0
  const arg = call.arguments[0]
  const body =
    arg?.type === 'ArrowFunctionExpression' || arg?.type === 'FunctionExpression'
      ? arg.body
      : undefined
  return body?.type === 'BlockStatement' && textOf(code, body).replaceAll(/\s/gu, '') === '{}'
}

/** What a stub takes, as the generator and a formatter write it, without whitespace. */
const STUB_HEADS: ReadonlySet<string> = new Set(['async()=>', 'async({input})=>'])

/** The body of an arrow function whose head is a stub's, or `undefined`. */
function stubHeadedBody(code: string, call: CallExpression) {
  const arg = call.arguments.length === 1 ? call.arguments[0] : undefined
  if (arg?.type !== 'ArrowFunctionExpression') return undefined
  const head = code.slice(arg.start, arg.body.start).replaceAll(/\s/gu, '')
  return STUB_HEADS.has(head) ? arg.body : undefined
}

function handlerOf(code: string, call: CallExpression | undefined): Handler | undefined {
  const span = argumentsSpan(call)
  if (call === undefined || span === undefined || isStubHandler(code, call)) return undefined
  const body = stubHeadedBody(code, call)
  return { text: textOf(code, span), body: body === undefined ? undefined : textOf(code, body) }
}

function extractCustomization(source: Source, procedure: Procedure): Customization {
  const { code } = source
  const handlerCall = findCall(procedure, 'handler')
  // What follows `.handler()`, a `.use()` among it, is kept as the text after it.
  const handlerIndex = procedure.calls.findIndex((entry) => entry.method === 'handler')
  const beforeHandler =
    handlerIndex === -1 ? procedure.calls : procedure.calls.slice(0, handlerIndex)
  const useNodes = beforeHandler
    .filter((entry) => entry.method === 'use')
    .map((entry) => ({
      text: `.use(${entry.call.arguments.map((arg) => textOf(code, arg)).join(', ')})`,
      beforeMethod: entry.next ?? 'handler',
    }))
  const postHandler =
    handlerCall === undefined ? '' : code.slice(handlerCall.end, procedure.statement.end).trimEnd()
  return {
    handler: handlerOf(code, handlerCall),
    useNodes,
    postHandler,
  }
}

function hasUserCode(custom: Customization) {
  return custom.handler !== undefined || custom.useNodes.length > 0 || custom.postHandler !== ''
}

/**
 * Where the user's handler goes in a generated statement: over the body of the stub when
 * what it takes is the generator's to write (`Handler.body`), over the whole argument
 * otherwise: more parameters (`async ({ input, context }) => …`) are the user's too, and a
 * handler need not be a function written in place at all (`myHandler`).
 */
function handlerReplacement(source: Source, procedure: Procedure, custom: Customization) {
  const call = findCall(procedure, 'handler')
  const span = argumentsSpan(call)
  if (custom.handler === undefined || call === undefined || span === undefined) return []
  const stubBody = custom.handler.body === undefined ? undefined : stubHeadedBody(source.code, call)
  return stubBody === undefined || custom.handler.body === undefined
    ? [{ ...span, insert: custom.handler.text }]
    : [{ start: stubBody.start, end: stubBody.end, insert: custom.handler.body }]
}

/**
 * The generated call of `procedure` a `.use()` that stood before `method` goes before: that
 * call, or the next one the generator writes after it when the document no longer gives the
 * procedure one (an `.output()` whose response lost its schema). A `.use()` that stood before
 * `.route()` in a file written for oRPC 1 goes before `.meta()`.
 */
function anchorCall(procedure: Procedure, method: string) {
  const from = GENERATED_ORDER.findIndex((each) =>
    each === 'meta' ? ROUTE_METHODS.has(method) : each === method,
  )
  return GENERATED_ORDER.slice(Math.max(from, 0))
    .map((each) =>
      each === 'meta'
        ? procedure.calls.find(
            (entry) => entry.method !== undefined && ROUTE_METHODS.has(entry.method),
          )?.call
        : findCall(procedure, each),
    )
    .find((call) => call !== undefined)
}

/** Re-applies the user's `.use()` calls, handler and post-handler calls to a generated statement. */
function mergeChain(source: Source, procedure: Procedure, custom: Customization) {
  const { start } = procedure.statement
  const positions = custom.useNodes.flatMap((useNode) => {
    const callee = anchorCall(procedure, useNode.beforeMethod)?.callee
    if (callee?.type !== 'MemberExpression' || callee.computed) return []
    return [{ pos: callee.property.start - 1, text: useNode.text }]
  })
  // The `.use()` calls that go before one call keep the order they were written in.
  const useInsertions = [...Map.groupBy(positions, (entry) => entry.pos)].map(([pos, entries]) => ({
    start: pos,
    end: pos,
    insert: entries.map((entry) => entry.text).join(''),
  }))
  // Positions in the file, applied last first to the text of the statement.
  const replacements = [
    ...useInsertions,
    ...handlerReplacement(source, procedure, custom),
  ].toSorted((a, b) => b.start - a.start)
  const merged = replacements.reduce(
    (text, rep) => `${text.slice(0, rep.start - start)}${rep.insert}${text.slice(rep.end - start)}`,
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
 * Regenerates a procedure file while keeping what the user wrote: handlers,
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
  const existingProcedures = procedures(existingFile)
  if (existingProcedures.length === 0) return generated
  const generatedFile = parse(generated)
  const generatedProcedures = procedures(generatedFile)
  const matches = matchProcedures(existingProcedures, generatedProcedures)
  const sections = generatedProcedures.flatMap((procedure) => {
    if (findCall(procedure, 'handler') === undefined) return []
    const match = matches.get(procedure.name)
    const custom = match === undefined ? undefined : extractCustomization(existingFile, match)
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
 * has as stubs (handler, `.use()` middleware, calls after `.handler(...)`), with the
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
  const own = procedures(file)
  const matches = matchProcedures(procedures(existingFile), own)
  const moved = own.flatMap((procedure) => {
    const match = matches.get(procedure.name)
    const custom = match === undefined ? undefined : extractCustomization(existingFile, match)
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
    // A handler whose head is the generator's is the same whatever that head reads now.
    (a.handler?.body ?? a.handler?.text) === (b.handler?.body ?? b.handler?.text) &&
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
  const existingProcedures = procedures(existingFile)
  // What each of `codes` holds for a procedure of the existing file, by the name it has there.
  const held = new Map(
    files.flatMap((file) => {
      const own = procedures(file)
      const matches = matchProcedures(existingProcedures, own)
      return own.flatMap((procedure) => {
        const match = matches.get(procedure.name)
        return match === undefined
          ? []
          : [[match.name, extractCustomization(file, procedure)] as const]
      })
    }),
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

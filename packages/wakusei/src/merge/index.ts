import type {
  CallExpression,
  ExportNamedDeclaration,
  ImportDeclaration,
  Node,
  ObjectExpression,
  Program,
} from 'oxc-parser'

import { descendantsWhere, parseSource, textOf, walk } from '../helper/syntax.js'

/**
 * The chain calls the generator writes; any other call (`.use()`, `.errors()`) is re-inserted
 * before the one it preceded. The route is `.meta(openapi(...))`; `.route(...)` is what a
 * file written for oRPC 1 has. The generator writes an `.errors()` too, the document's errors,
 * but one of the user's is theirs: it is kept without the codes the generator's names (see
 * {@link withoutGeneratedErrors}).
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
 * `.meta()` and `.route()` alike: a call of the user's whose generated call is gone goes
 * before the next one there is.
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
  /**
   * What the chain starts from, up to its first generated call, as written: a builder of
   * the user's (`base`, `authed.getItems`, `os.$context<Context>().use(auth)`). `undefined`
   * for the generator's own, `os` (or `os.getItems` in a template).
   */
  readonly root: string | undefined
  /** `undefined` for the stub the generator writes, which is no one's code. */
  readonly handler: Handler | undefined
  /**
   * The calls the generator does not write between its own (`.use(...)`, `.errors({...})`), as
   * written, each with the generated call it stood before. An `.errors()` comes without the
   * codes the generator writes for the procedure (see {@link withoutGeneratedErrors}).
   */
  readonly calls: readonly { readonly text: string; readonly beforeMethod: string }[]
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

/** The codes the `.errors({...})` of a chain name, the document's errors in a generated one. */
function declaredErrorCodes(procedure: Procedure): ReadonlySet<string> {
  return new Set(
    procedure.calls.flatMap((entry) => {
      const object = entry.call.arguments[0]
      return entry.method === 'errors' && object?.type === 'ObjectExpression'
        ? object.properties.flatMap((property) => propertyName(property) ?? [])
        : []
    }),
  )
}

/**
 * The codes of the errors each procedure of the generated files `codes` declares, by its name,
 * which is one procedure's across them all: what the merge takes out of an `.errors()` of the
 * user's (see {@link mergeProcedureBodies}).
 */
export function generatedErrorCodes(
  codes: readonly string[],
): ReadonlyMap<string, ReadonlySet<string>> {
  return new Map(
    codes.flatMap((code) =>
      procedures(parse(code)).map(
        (procedure) => [procedure.name, declaredErrorCodes(procedure)] as const,
      ),
    ),
  )
}

/**
 * The name of a property of an object literal, when it is written as one (`code`, `'code'`);
 * `undefined` for a computed key (`[key]`) and a spread (`...rest`).
 */
function propertyName(property: ObjectExpression['properties'][number]) {
  if (property.type !== 'Property' || property.computed) return undefined
  if (property.key.type === 'Identifier') return property.key.name
  return property.key.type === 'Literal' && typeof property.key.value === 'string'
    ? property.key.value
    : undefined
}

/** The text of the property `name` of an object literal, when it is a string literal. */
function stringProperty(object: Node, name: string) {
  if (object.type !== 'ObjectExpression') return undefined
  const value = object.properties.flatMap((property) =>
    property.type === 'Property' &&
    propertyName(property) === name &&
    property.value.type === 'Literal'
      ? [property.value.value]
      : [],
  )[0]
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
 * that one already went to the procedure of its own route, or is no procedure: an export whose
 * chain has no `.handler(...)` (a helper, `export const getPetsCount = () => …`) is the user's
 * code, which a new route of its name does not take over.
 */
function matchProcedures(existing: readonly Procedure[], generated: readonly Procedure[]) {
  // Reversed, so that of two procedures declaring one route the first is kept.
  const byRoute = new Map(
    existing.toReversed().flatMap((procedure) => {
      const route = routeOf(procedure)
      return route === undefined ? [] : [[route, procedure] as const]
    }),
  )
  const byName = new Map(
    existing.flatMap((procedure) =>
      findCall(procedure, 'handler') === undefined ? [] : [[procedure.name, procedure] as const],
    ),
  )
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
 * The bodies of a stub as the generator writes them, read without whitespace and `;` and
 * with `'` for `"`: the empty block, and one that throws `NOT_IMPLEMENTED`, as earlier
 * versions wrote it.
 */
const STUB_BODIES: ReadonlySet<string> = new Set(
  ['{}', '{ throw new ORPCError("NOT_IMPLEMENTED") }'].map((body) => body.replaceAll(' ', '')),
)

/**
 * Whether `.handler(...)` still holds the stub the generator writes: one function whose
 * body is a stub's (`STUB_BODIES`). An expression body (`async () => read()`), a reference to
 * a function (`myHandler`) and a block with as much as a comment in it are the user's.
 */
function isStubHandler(code: string, call: CallExpression) {
  if (call.arguments.length !== 1) return call.arguments.length === 0
  const arg = call.arguments[0]
  const body =
    arg?.type === 'ArrowFunctionExpression' || arg?.type === 'FunctionExpression'
      ? arg.body
      : undefined
  return (
    body?.type === 'BlockStatement' &&
    STUB_BODIES.has(textOf(code, body).replaceAll(/[\s;]/gu, '').replaceAll("'", '"'))
  )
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

function isGeneratedMethod(method: string | undefined) {
  return method !== undefined && GENERATED_METHODS.has(method)
}

/** The object the first generated call of a chain is made on: `os` in `os.meta(…)`. */
function rootOf(procedure: Procedure) {
  const callee = procedure.calls.find((entry) => isGeneratedMethod(entry.method))?.call.callee
  return callee?.type === 'MemberExpression' ? callee.object : undefined
}

/**
 * What stands before the first element of a list, or after the comma that ends the one
 * before: whitespace and comments, then that comma. The comma alone is the second group's.
 */
const SEPARATOR = /^((?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*(?:\n|$))*),/u

/**
 * An `.errors({...})` of the user's, whose name starts at `from`, as the merge writes it
 * again: without the properties that name a code of `codes`, the errors the generator writes
 * for the procedure in an `.errors()` of its own, from the document, which wins. `undefined`
 * when no property is left. A call that names none of them, or whose argument is no object
 * literal (`.errors(shared)`), is kept as written. A property kept comes with what stands
 * before it, its comments.
 */
function withoutGeneratedErrors(
  code: string,
  call: CallExpression,
  from: number,
  codes: ReadonlySet<string>,
) {
  const object = call.arguments.length === 1 ? call.arguments[0] : undefined
  const isGenerated = (property: ObjectExpression['properties'][number]) => {
    const name = propertyName(property)
    return name !== undefined && codes.has(name)
  }
  if (object?.type !== 'ObjectExpression' || !object.properties.some(isGenerated)) {
    return `.${code.slice(from, call.end)}`
  }
  const { properties } = object
  if (properties.every(isGenerated)) return undefined
  const kept = properties.flatMap((property, index) =>
    isGenerated(property)
      ? []
      : [
          `${code.slice(properties[index - 1]?.end ?? object.start + 1, property.start).replace(SEPARATOR, '$1')}${textOf(code, property)}`,
        ],
  )
  // What stands after the last property, its comma aside: a comment that ends the object.
  const rest = code
    .slice(properties.at(-1)?.end ?? object.start + 1, object.end - 1)
    .replace(SEPARATOR, '$1')
  return `.${code.slice(from, object.start)}{${kept.join(',')}${rest}}${code.slice(object.end, call.end)}`
}

function extractCustomization(
  source: Source,
  procedure: Procedure,
  errorCodes: ReadonlySet<string> = new Set(),
): Customization {
  const { code } = source
  const handlerCall = findCall(procedure, 'handler')
  const first = procedure.calls.findIndex((entry) => isGeneratedMethod(entry.method))
  // What follows `.handler()`, a `.use()` among it, is kept as the text after it.
  const handlerIndex = procedure.calls.findIndex((entry) => entry.method === 'handler')
  const calls = procedure.calls
    .slice(first + 1, handlerIndex === -1 ? undefined : handlerIndex)
    .flatMap((entry) => {
      const { callee } = entry.call
      if (
        first === -1 ||
        isGeneratedMethod(entry.method) ||
        callee.type !== 'MemberExpression' ||
        callee.computed
      ) {
        return []
      }
      const text =
        entry.method === 'errors'
          ? withoutGeneratedErrors(code, entry.call, callee.property.start, errorCodes)
          : `.${code.slice(callee.property.start, entry.call.end)}`
      return text === undefined ? [] : [{ text, beforeMethod: entry.next ?? 'handler' }]
    })
  const root = rootOf(procedure)
  const rootText = root === undefined ? undefined : textOf(code, root)
  // The `;` that ends the statement is no call of the user's.
  const postHandler =
    handlerCall === undefined
      ? ''
      : code.slice(handlerCall.end, procedure.statement.end).replace(/\s*;?\s*$/u, '')
  return {
    root:
      rootText === undefined ||
      [`os`, `os.${procedure.name}`].includes(rootText.replaceAll(/\s/gu, ''))
        ? undefined
        : rootText,
    handler: handlerOf(code, handlerCall),
    calls,
    postHandler,
  }
}

function hasUserCode(custom: Customization) {
  return (
    custom.root !== undefined ||
    custom.handler !== undefined ||
    custom.calls.length > 0 ||
    custom.postHandler !== ''
  )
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
 * The generated call of `procedure` a call of the user's that stood before `method` goes
 * before: that call, or the next one the generator writes after it when the document no
 * longer gives the procedure one (an `.output()` whose response lost its schema). A call that
 * stood before `.route()` in a file written for oRPC 1 goes before `.meta()`.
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

/**
 * Re-applies what the user wrote to a generated statement: the builder the chain starts
 * from, the calls the generator does not write, the handler and the calls after it.
 */
function mergeChain(source: Source, procedure: Procedure, custom: Customization) {
  const { start } = procedure.statement
  const positions = custom.calls.flatMap((call) => {
    const callee = anchorCall(procedure, call.beforeMethod)?.callee
    if (callee?.type !== 'MemberExpression' || callee.computed) return []
    return [{ pos: callee.property.start - 1, text: call.text }]
  })
  // The calls that go before one call keep the order they were written in.
  const insertions = [...Map.groupBy(positions, (entry) => entry.pos)].map(([pos, entries]) => ({
    start: pos,
    end: pos,
    insert: entries.map((entry) => entry.text).join(''),
  }))
  const root = rootOf(procedure)
  // Positions in the file, applied last first to the text of the statement.
  const replacements = [
    ...(custom.root === undefined || root === undefined
      ? []
      : [{ start: root.start, end: root.end, insert: custom.root }]),
    ...insertions,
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

/** Whether `specifier` names a module the generator owns the imports of in a file it writes. */
function isOwnedModule(specifier: string, owned: ReadonlySet<string>) {
  return (
    owned.has(specifier) ||
    GENERATED_PACKAGES.some((pkg) => specifier === pkg || specifier.startsWith(`${pkg}/`))
  )
}

/**
 * The imports of a merged file. The generated ones come first, each with the named
 * specifiers the user added to an import of its module (`ORPCError` beside `os`). The
 * existing ones follow in their order: one of a module the generator does not own as it
 * was, and what is left of one it does, a side-effect import
 * (`import '@orpc/server/extensions/callable'`) whole and specifiers that cannot join a
 * generated import (`import type`, beside `import * as`) in a declaration of their own. A
 * specifier of a module the generator owns is written only for a name in `wanted`.
 */
function mergeImports(
  existing: Source,
  generated: Source,
  owned: ReadonlySet<string>,
  wanted: ReadonlySet<string>,
) {
  const generatedImports = importsOf(generated)
  const generatedNames = importedNames(generated)
  // The first generated import of each module that takes named specifiers.
  const joinable = new Map(
    generatedImports
      .filter(
        (decl) =>
          decl.importKind !== 'type' &&
          decl.specifiers.every((specifier) => specifier.type !== 'ImportNamespaceSpecifier'),
      )
      .toReversed()
      .map((decl) => [decl.source.value, decl] as const),
  )
  const extras = importsOf(existing).flatMap((decl) =>
    isOwnedModule(decl.source.value, owned)
      ? decl.specifiers
          .filter(
            (specifier) =>
              wanted.has(specifier.local.name) && !generatedNames.has(specifier.local.name),
          )
          .map((specifier) => ({
            decl,
            specifier,
            joins:
              specifier.type === 'ImportSpecifier' &&
              decl.importKind !== 'type' &&
              joinable.has(decl.source.value),
          }))
      : [],
  )
  const joins = Map.groupBy(
    extras.filter((extra) => extra.joins),
    (extra) => extra.decl.source.value,
  )
  const apart = new Set(extras.filter((extra) => !extra.joins).map((extra) => extra.specifier))
  return [
    ...generatedImports.flatMap(
      (decl) =>
        importOf(
          generated,
          decl,
          wanted,
          joinable.get(decl.source.value) === decl
            ? (joins.get(decl.source.value) ?? []).map((extra) =>
                textOf(existing.code, extra.specifier),
              )
            : [],
        ) ?? [],
    ),
    ...importsOf(existing).flatMap((decl) => {
      if (!isOwnedModule(decl.source.value, owned) || decl.specifiers.length === 0) {
        return [importText(existing.code, decl)]
      }
      const names = new Set(
        decl.specifiers
          .filter((specifier) => apart.has(specifier))
          .map((specifier) => specifier.local.name),
      )
      return importOf(existing, decl, names) ?? []
    }),
  ].join('\n')
}

/**
 * The names a top-level statement declares, as far as they can take one the generator
 * declares or imports: `const os = …`, `function f() {}`, `class C {}`, exported or not.
 */
function declaredNames(statement: Program['body'][number]): readonly string[] {
  const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
  if (node?.type === 'VariableDeclaration') {
    return node.declarations.flatMap((declarator) =>
      declarator.id.type === 'Identifier' ? [declarator.id.name] : [],
    )
  }
  return (node?.type === 'FunctionDeclaration' || node?.type === 'ClassDeclaration') &&
    node.id !== null
    ? [node.id.name]
    : []
}

/**
 * The names a top-level statement of the generator's declares, a schema and its type among
 * them: those of {@link declaredNames}, each name a destructuring `const` binds
 * (`const { Node } = scope(…).export()`), `type T = …`, `interface I {}`, `enum E {}` and
 * `namespace N {}`.
 */
function namesOf(statement: Program['body'][number]): readonly string[] {
  const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
  if (
    node?.type === 'TSTypeAliasDeclaration' ||
    node?.type === 'TSInterfaceDeclaration' ||
    node?.type === 'TSEnumDeclaration'
  ) {
    return [node.id.name]
  }
  if (node?.type === 'TSModuleDeclaration') {
    return node.id.type === 'Identifier' ? [node.id.name] : []
  }
  if (node?.type !== 'VariableDeclaration') return declaredNames(statement)
  return node.declarations.flatMap((declarator) =>
    descendantsWhere(
      declarator.id,
      (candidate): candidate is Node & { readonly type: 'Identifier' } =>
        candidate.type === 'Identifier',
    ).map((identifier) => identifier.name),
  )
}

/** How a top-level statement declares its names: `export type`, `const`, `interface`, … */
function shapeOf(statement: Program['body'][number]) {
  const isExported = statement.type === 'ExportNamedDeclaration'
  const node = isExported ? statement.declaration : statement
  const kind = node?.type === 'VariableDeclaration' ? node.kind : (node?.type ?? statement.type)
  return isExported ? `export ${kind}` : kind
}

/** Whether `statement` declares a type alone (`type T = …`, `interface I {}`), not exported. */
function isPrivateType(statement: Program['body'][number]) {
  return statement.type === 'TSTypeAliasDeclaration' || statement.type === 'TSInterfaceDeclaration'
}

/**
 * Each name a top-level statement declares, in each namespace it takes it in: `value:PetSchema`
 * for a `const`, `type:Pet` for a `type`, both for a class, an enum or a namespace. A value and
 * a type of one name do not collide.
 */
function spacedNamesOf(statement: Program['body'][number]) {
  const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
  const spaces =
    node?.type === 'TSTypeAliasDeclaration' || node?.type === 'TSInterfaceDeclaration'
      ? ['type']
      : node?.type === 'VariableDeclaration' || node?.type === 'FunctionDeclaration'
        ? ['value']
        : ['value', 'type']
  return namesOf(statement).flatMap((name) => spaces.map((space) => `${space}:${name}`))
}

/** The name of a binding of {@link spacedNamesOf}: `Pet` for `type:Pet`. */
function nameOfBinding(binding: string) {
  return binding.slice(binding.indexOf(':') + 1)
}

/** The names `node` reads or declares: every identifier in it. */
function identifiersIn(node: Node) {
  return new Set(
    descendantsWhere(
      node,
      (candidate): candidate is Node & { readonly name: string } => candidate.type === 'Identifier',
    ).map((candidate) => candidate.name),
  )
}

/**
 * The text of the top-level statement at `index`, with its comments: those on the lines
 * above it, up to the statement before, and one after it on its own line.
 */
function statementText(code: string, statements: Program['body'], index: number) {
  const statement = statements[index]
  if (statement === undefined) return ''
  const previous = statements.at(index - 1)
  // What follows the statement before on its own line is that one's.
  const newline = index === 0 || previous === undefined ? -1 : code.indexOf('\n', previous.end)
  const start =
    index === 0 ? 0 : newline === -1 || newline >= statement.start ? statement.start : newline + 1
  const lineEnd = code.indexOf('\n', statement.end)
  const rest = code.slice(statement.end, lineEnd === -1 ? code.length : lineEnd)
  const next = statements[index + 1]
  const end =
    (next === undefined || next.start >= statement.end + rest.length) &&
    /^\s*(?:\/\/.*|\/\*.*?\*\/\s*)$/u.test(rest)
      ? statement.end + rest.length
      : statement.end
  return code.slice(start, end).trim()
}

/**
 * Regenerates a procedure file while keeping what the user wrote: handlers, `.use()`
 * middleware in its position, calls after `.handler(...)`, every other top-level statement
 * (a helper, a constant, `const os = implement(contract).$context<…>()`) with its comments,
 * and the imports that code reads. An `.errors()` of the user's is kept without the codes the
 * generated chain's `.errors()` names, which is the document's: one that names nothing else
 * (the one an earlier run wrote) goes. The statements keep their place: those above every
 * procedure stay above them, one between two procedures stays before the procedure that
 * followed it, the rest go last. A statement the generator writes too comes back as
 * generated, unless the user's code declares a name it declares (`const os`): the user's wins.
 * Procedures the spec no longer has are dropped; new ones arrive as stubs. `managed` lists
 * the project modules whose imports the generator owns: of a module it owns, only the
 * specifiers the merged code reads are kept, and an import of any other module as it was.
 * `retired` lists statements the generator wrote before and writes no more (a template's
 * `const os = implement(contract)` once its stubs import `os`): one the existing file holds
 * as it was written goes, as a statement the generator writes now would; one the user
 * changed is theirs.
 *
 * A procedure whose name the user's code binds (a helper of that name, exported or not, that
 * is no procedure, or an import of a module the generator does not own) cannot be written
 * beside it, and the user's code is not the merge's to drop: the file is answered as it is,
 * with the name in `conflicts`, for the run to stop on before it writes a file.
 *
 * `ownsDeclarations` is for a module that holds more of the generator's than its procedures,
 * the schemas of a single-file output: every statement the generator writes beside the
 * procedures is written again, read by a procedure or not, in place of the statement of the
 * existing file that declares one of its names (a schema as an earlier run wrote it, which
 * the document has changed since). A name is the generator's in the namespace it takes: a
 * value of the user's (`const Pet`) beside the generator's type `Pet` is theirs, and stays. A
 * statement of the existing file is the generator's when it declares each name the generator
 * declares too as the generator does: a value in the same form (`export const PetSchema`), a
 * type as the generator writes it, or one a value of the generator's reads (`type Node` of
 * `NodeSchema: z.ZodType<Node>`). Any other is the user's (`interface Pet`, `enum Pet`, an
 * `export type Pet` of their own), and its name is in `conflicts`, as one an import of theirs
 * binds is: the user's code cannot win such a name. A type that is not exported, which the
 * generator's statements read and nothing else does, is one an earlier version wrote under
 * another name (`type NodeType`), and goes with them. A declaration the generator no longer
 * writes (a schema the document dropped) cannot be told from a helper, and stays, unless
 * `retired` names it as an earlier run wrote it.
 *
 * An existing file that does not parse has an empty tree, in which every procedure looks
 * missing: merging would write the stubs over the edit that broke it. It is returned as it
 * is instead, and the merge is taken up on the first run after it parses again.
 */
export function mergeProcedureFile(
  existing: string,
  generated: string,
  managed: ReadonlySet<string> = new Set(),
  retired: readonly string[] = [],
  ownsDeclarations = false,
): { readonly code: string; readonly conflicts: readonly string[] } {
  const existingFile = parse(existing)
  if (existingFile.errors.length > 0) return { code: existing, conflicts: [] }
  const generatedFile = parse(generated)
  const existingProcedures = procedures(existingFile)
  // Beside the procedures, a module of the generator's own declarations exports what is none:
  // an `export const` without a handler, a schema.
  const generatedProcedures = procedures(generatedFile).filter(
    (procedure) => !ownsDeclarations || findCall(procedure, 'handler') !== undefined,
  )
  const generatedStatements = new Set<Program['body'][number]>(
    generatedProcedures.map((procedure) => procedure.statement),
  )
  const matches = matchProcedures(existingProcedures, generatedProcedures)
  const sections = generatedProcedures.flatMap((procedure) => {
    if (findCall(procedure, 'handler') === undefined) return []
    const match = matches.get(procedure.name)
    const custom =
      match === undefined
        ? undefined
        : extractCustomization(existingFile, match, declaredErrorCodes(procedure))
    return [
      {
        name: procedure.name,
        statement: match?.statement,
        text:
          custom !== undefined && hasUserCode(custom)
            ? mergeChain(generatedFile, procedure, custom)
            : textOf(generated, procedure.statement),
      },
    ]
  })
  // What the generator writes beside the procedures (`const os=implement(contract)`).
  const preamble = generatedFile.program.body.filter(
    (statement) =>
      statement.type !== 'ImportDeclaration' &&
      (procedureOf(statement) === undefined ||
        (ownsDeclarations && !generatedStatements.has(statement))),
  )
  const preambleKeys = new Set([
    ...preamble.map((statement) => statementKey(generatedFile, statement)),
    ...retired.map(keyOf),
  ])
  // What the generator declares beside the procedures of a module that owns its declarations,
  // each name in the namespace it takes (`value:PetSchema`, `type:Pet`), with its statement.
  const ownedBindings = new Map(
    (ownsDeclarations ? preamble : []).flatMap((statement) =>
      spacedNamesOf(statement).map((binding) => [binding, statement] as const),
    ),
  )
  const { body } = existingFile.program
  // A value of the existing file the generator declares in the same form (`export const
  // PetSchema`): the generator's, as an earlier run wrote it, the document changed since or not.
  const isGeneratorsValue = (statement: Program['body'][number], binding: string) => {
    const declaration = ownedBindings.get(binding)
    return (
      binding.startsWith('value:') &&
      declaration !== undefined &&
      shapeOf(statement) === shapeOf(declaration)
    )
  }
  // Whether a value of the generator's in the existing file, other than `statement`, reads
  // `name` (`NodeSchema: z.ZodType<Node>`).
  const isReadByGeneratorsValue = (statement: Program['body'][number], name: string) =>
    body.some(
      (other) =>
        other !== statement &&
        spacedNamesOf(other).some(
          (each) => ownedBindings.has(each) && isGeneratorsValue(other, each),
        ) &&
        identifiersIn(other).has(name),
    )
  // A type of the generator's is the one it writes (`export type Pet=z.infer<typeof
  // PetSchema>`), or one a value of the generator's in the existing file reads (`type Node`
  // of `NodeSchema: z.ZodType<Node>`), the document changed since or not. A private type alias
  // such a value reads is one an earlier version wrote for a recursive schema (`type ErrorType`
  // of `ErrorSchema: z.ZodType<ErrorType>`), whose name the type it exports now takes. Any other
  // type of that name is the user's: one an earlier version wrote was named otherwise.
  const isGeneratorsType = (statement: Program['body'][number], binding: string) => {
    const declaration = ownedBindings.get(binding)
    if (!binding.startsWith('type:') || declaration === undefined) return false
    if (statement.type === 'TSTypeAliasDeclaration') {
      return isReadByGeneratorsValue(statement, nameOfBinding(binding))
    }
    return (
      shapeOf(statement) === shapeOf(declaration) &&
      (statementKey(existingFile, statement) === statementKey(generatedFile, declaration) ||
        isReadByGeneratorsValue(statement, nameOfBinding(binding)))
    )
  }
  // A statement that declares a name of the generator's is the generator's when it declares
  // each such name as the generator does; otherwise it is the user's, and the name a conflict.
  const isGenerators = (statement: Program['body'][number]) => {
    const shared = spacedNamesOf(statement).filter((binding) => ownedBindings.has(binding))
    return (
      shared.length > 0 &&
      shared.every(
        (binding) => isGeneratorsValue(statement, binding) || isGeneratorsType(statement, binding),
      )
    )
  }
  const matched = new Set([...matches.values()].map((procedure) => procedure.statement))
  // A procedure of the existing file: one the document still has, or a chain that ends in
  // a handler, of a procedure it no longer has. Either is the generator's to write.
  const isProcedure = (statement: Program['body'][number]) => {
    const procedure = procedureOf(statement)
    return (
      procedure !== undefined &&
      (matched.has(procedure.statement) || findCall(procedure, 'handler') !== undefined)
    )
  }
  const sectionAt = (statement: Program['body'][number]) =>
    sections.findIndex((section) => section.statement === statement)
  const isReplaced = (statement: Program['body'][number]) =>
    preambleKeys.has(statementKey(existingFile, statement)) || isGenerators(statement)
  const written = body.flatMap((statement, index) => {
    if (statement.type === 'ImportDeclaration' || isProcedure(statement) || isReplaced(statement)) {
      return []
    }
    return [
      {
        statement,
        text: statementText(existing, body, index),
        // Where it goes among the sections: above them all, before the section of the
        // first procedure after it that the merge writes again, or after them all.
        at: body.slice(0, index).some(isProcedure)
          ? (body
              .slice(index + 1)
              .map(sectionAt)
              .find((at) => at !== -1) ?? sections.length)
          : -1,
      },
    ]
  })
  // A type an earlier version wrote that this one names otherwise (`type NodeType` of
  // `NodeSchema: z.ZodType<NodeType>`): not exported, read by a statement the generator writes
  // again, and by nothing that stays, written or kept.
  const replaced = body.filter(
    (statement) =>
      statement.type !== 'ImportDeclaration' && !isProcedure(statement) && isReplaced(statement),
  )
  const sectionNames = parse(sections.map((section) => section.text).join('\n\n'))
  const stays = (name: string, entry: (typeof written)[number]) =>
    sectionNames.errors.length > 0 ||
    identifierNames(generated).has(name) ||
    identifiersIn(sectionNames.program).has(name) ||
    written.some((other) => other !== entry && identifiersIn(other.statement).has(name))
  const kept = written.filter(
    (entry) =>
      !(
        ownsDeclarations &&
        isPrivateType(entry.statement) &&
        namesOf(entry.statement).every(
          (name) =>
            replaced.some((statement) => identifiersIn(statement).has(name)) && !stays(name, entry),
        )
      ),
  )
  if (existingProcedures.length === 0 && kept.length === 0) {
    return { code: generated, conflicts: [] }
  }
  const owned = new Set([...managed, ...importsOf(generatedFile).map((decl) => decl.source.value)])
  // The names the user's code binds: by an import the generator does not own, or by a
  // statement of the user's.
  const userImports = importsOf(existingFile)
    .filter((decl) => !isOwnedModule(decl.source.value, owned))
    .flatMap((decl) => decl.specifiers.map((specifier) => specifier.local.name))
  const users = new Set([
    ...userImports,
    ...kept.flatMap((entry) => declaredNames(entry.statement)),
  ])
  // An import may bind a value or a type; a statement binds what it declares.
  const userBindings = new Set([
    ...userImports.flatMap((name) => [`value:${name}`, `type:${name}`]),
    ...kept.flatMap((entry) =>
      ownsDeclarations
        ? spacedNamesOf(entry.statement)
        : declaredNames(entry.statement).map((name) => `value:${name}`),
    ),
  ])
  const conflicts = [
    ...new Set(
      [
        ...generatedProcedures.map((procedure) => `value:${procedure.name}`),
        ...ownedBindings.keys(),
      ]
        .filter((binding) => userBindings.has(binding))
        .map(nameOfBinding),
    ),
  ]
  if (conflicts.length > 0) return { code: existing, conflicts }
  // A stable sort: the statements that go to one place keep their order.
  const placed = [
    ...kept,
    ...sections.map((section, index) => ({ at: index + 0.5, text: section.text })),
  ]
    .toSorted((a, b) => a.at - b.at)
    .map((part) => part.text)
  const rest = placed.join('\n\n')
  // What the rest reads, or `undefined` for a rest that does not parse.
  const restNames = parse(rest).errors.length > 0 ? undefined : identifierNames(rest)
  const parts = [
    ...preamble
      .filter((statement) => {
        const names = declaredNames(statement)
        return (
          ownsDeclarations ||
          (!names.some((name) => users.has(name)) &&
            // A builder no procedure starts from any more is left out.
            (names.length === 0 ||
              restNames === undefined ||
              names.some((name) => restNames.has(name))))
        )
      })
      .map((statement) => textOf(generated, statement)),
    ...placed,
  ]
  const code = parts.join('\n\n')
  // A merged file that does not parse reads every name, so no import is lost on the way.
  const read = parse(code).errors.length > 0 ? undefined : identifierNames(code)
  const wanted = new Set(
    [...importedNames(generatedFile), ...importedNames(existingFile)].filter(
      (name) => (read === undefined || read.has(name)) && !users.has(name),
    ),
  )
  const imports = mergeImports(existingFile, generatedFile, owned, wanted)
  return {
    code: `${[imports, ...parts].filter((part) => part !== '').join('\n\n')}\n`,
    conflicts: [],
  }
}

/**
 * The names a module exports a value under (`export const os = …`, `export { os }`,
 * `export { os } from './orpc'`); `undefined` for a module that does not parse. What
 * `export *` brings is not known without the module it names, and is left out.
 */
export function exportedNames(code: string): ReadonlySet<string> | undefined {
  const source = parse(code)
  if (source.errors.length > 0) return undefined
  return new Set(
    source.program.body.flatMap((statement) => {
      if (statement.type !== 'ExportNamedDeclaration' || statement.exportKind === 'type') {
        return []
      }
      if (statement.declaration !== null) return declaredNames(statement)
      return statement.specifiers.flatMap((specifier) => {
        if (specifier.exportKind === 'type') return []
        const { exported } = specifier
        return [exported.type === 'Literal' ? exported.value : exported.name]
      })
    }),
  )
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
 * An import of `source` with only the specifiers that bind one of `names`, and the named
 * specifiers `extras` (as written) after them, or `undefined` when it binds nothing:
 * `import d, { a, b as c } from 'x'` for `a` and `c` is `import { a, b as c } from 'x'`.
 */
function importOf(
  source: Source,
  decl: ImportDeclaration,
  names: ReadonlySet<string>,
  extras: readonly string[] = [],
) {
  const kept = decl.specifiers.filter((specifier) => names.has(specifier.local.name))
  if (kept.length === 0 && extras.length === 0) return undefined
  if (kept.length === decl.specifiers.length && extras.length === 0) {
    return importText(source.code, decl)
  }
  const named = [
    ...kept
      .filter((specifier) => specifier.type === 'ImportSpecifier')
      .map((specifier) => textOf(source.code, specifier)),
    ...extras,
  ]
  const clauses = [
    ...kept
      .filter((specifier) => specifier.type !== 'ImportSpecifier')
      .map((specifier) => textOf(source.code, specifier)),
    ...(named.length > 0 ? [`{${named.join(',')}}`] : []),
  ]
  const kind = decl.importKind === 'type' ? 'import type ' : 'import '
  return `${kind}${clauses.join(',')} from ${textOf(source.code, decl.source)}`
}

/** What binds a name at the top of a file: an import of it, or a statement that declares it. */
type Binding =
  | {
      readonly kind: 'import'
      readonly decl: ImportDeclaration
      readonly specifier: ImportDeclaration['specifiers'][number]
    }
  | { readonly kind: 'statement'; readonly key: string; readonly isProcedure: boolean }

/** A name bound by an import. */
type ImportBinding = Extract<Binding, { readonly kind: 'import' }>

/** Where a code reads a name: a shorthand property (`{ read }`) whole. */
type Read = { readonly start: number; readonly end: number; readonly isShorthand: boolean }

/** The name an import takes from its module: `default` and `*` for those two forms. */
function importedName(specifier: ImportDeclaration['specifiers'][number]) {
  if (specifier.type === 'ImportDefaultSpecifier') return 'default'
  if (specifier.type === 'ImportNamespaceSpecifier') return '*'
  return specifier.imported.type === 'Identifier'
    ? specifier.imported.name
    : specifier.imported.value
}

/** The names bound at the top of a file, types included, each with what binds it. */
function bindingsOf(source: Source): ReadonlyMap<string, Binding> {
  return new Map<string, Binding>([
    ...importsOf(source).flatMap((decl) =>
      decl.specifiers.map(
        (specifier) => [specifier.local.name, { kind: 'import', decl, specifier }] as const,
      ),
    ),
    ...source.program.body.flatMap((statement) => {
      const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
      const names =
        node?.type === 'TSTypeAliasDeclaration' ||
        node?.type === 'TSInterfaceDeclaration' ||
        node?.type === 'TSEnumDeclaration'
          ? [node.id.name]
          : declaredNames(statement)
      const binding = {
        kind: 'statement',
        key: statementKey(source, statement),
        isProcedure: procedureOf(statement) !== undefined,
      } as const
      return names.map((name) => [name, binding] as const)
    }),
  ])
}

/**
 * Whether two files bind a name to the same thing: an import of the same name from the same
 * module (both files are in one directory, so a relative module reads the same), a statement
 * that reads the same, or a procedure, which the merge makes one.
 */
function isSameBinding(a: Binding, b: Binding) {
  if (a.kind === 'import' && b.kind === 'import') {
    return (
      a.decl.source.value === b.decl.source.value &&
      importedName(a.specifier) === importedName(b.specifier)
    )
  }
  if (a.kind === 'statement' && b.kind === 'statement') {
    return (a.isProcedure && b.isProcedure) || a.key === b.key
  }
  return false
}

/** Whether `node` declares the name of `identifier` where it stands: a binding, not a read. */
function isDeclaration(identifier: Node, node: Node | undefined, outer: Node | undefined) {
  if (node === undefined) return false
  if (node.type === 'VariableDeclarator') return node.id === identifier
  if (
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionExpression' ||
    node.type === 'FunctionDeclaration'
  ) {
    return (
      node.params.some((param) => param === identifier) || ('id' in node && node.id === identifier)
    )
  }
  if (
    node.type === 'ClassDeclaration' ||
    node.type === 'ClassExpression' ||
    node.type === 'TSTypeAliasDeclaration' ||
    node.type === 'TSInterfaceDeclaration' ||
    node.type === 'TSEnumDeclaration'
  ) {
    return node.id === identifier
  }
  if (node.type === 'CatchClause') return node.param === identifier
  if (node.type === 'TSTypeParameter') return node.name === identifier
  if (node.type === 'AssignmentPattern') return node.left === identifier
  // `{ a: b }` and `{ a }` in a pattern declare `b` and `a`.
  if (node.type === 'Property') {
    return outer?.type === 'ObjectPattern' && (node.value === identifier || node.shorthand)
  }
  return node.type === 'ArrayPattern' || node.type === 'RestElement'
}

/** Whether `identifier` names no binding where it stands: an object key, a member, a label. */
function isName(identifier: Node, node: Node | undefined) {
  if (node === undefined) return false
  if (node.type === 'MemberExpression') return !node.computed && node.property === identifier
  if (node.type === 'Property') return !node.computed && !node.shorthand && node.key === identifier
  if (
    node.type === 'MethodDefinition' ||
    node.type === 'PropertyDefinition' ||
    node.type === 'TSPropertySignature' ||
    node.type === 'TSMethodSignature'
  ) {
    return !node.computed && node.key === identifier
  }
  if (node.type === 'TSQualifiedName') return node.right === identifier
  if (node.type === 'TSEnumMember') return node.id === identifier
  return (
    node.type === 'LabeledStatement' ||
    node.type === 'BreakStatement' ||
    node.type === 'ContinueStatement'
  )
}

/**
 * Where `program` reads the name `name`, a shorthand property (`{ read }`) whole; `undefined`
 * when it declares `name` anywhere itself: which reads are of the import then cannot be told
 * without scopes.
 */
function readsOf(program: Node, name: string) {
  const sites = new Map<number, Read>()
  const declarations: Node[] = []
  walk(program, (node, ancestors) => {
    if (node.type !== 'Identifier' || node.name !== name) return
    const parent = ancestors.at(-1)
    if (isDeclaration(node, parent, ancestors.at(-2))) {
      declarations.push(node)
      return
    }
    if (isName(node, parent)) return
    const isShorthand = parent?.type === 'Property' && parent.shorthand
    const site = isShorthand ? parent : node
    sites.set(site.start, { start: site.start, end: site.end, isShorthand })
  })
  return declarations.length > 0 ? undefined : [...sites.values()]
}

/**
 * A name a carried code reads that the file it comes from binds, and the file it goes to does
 * not, or binds otherwise.
 */
type Need = {
  readonly name: string
  /** The import to carry, or `undefined` when the name cannot keep what it is. */
  readonly binding: ImportBinding | undefined
  /** The reads to rename: none when the file it goes to does not bind the name. */
  readonly reads: readonly Read[]
}

/** An import a carried code comes with, under the name `local`, and the reads it renames. */
type CarriedImport = {
  readonly binding: ImportBinding
  readonly local: string
  readonly reads: readonly Read[]
}

/**
 * What the names `text` reads need to keep what they are, `text` going from a file that binds
 * them as `source` does to one that binds them as `target` does. A statement of the first file
 * needs nothing when the second has no such name: the second failing to compile shows it, and
 * neither does one whose key is in `retired`, the generator's own that the second replaces.
 */
function needsOf(
  text: string,
  source: ReadonlyMap<string, Binding>,
  target: ReadonlyMap<string, Binding>,
  retired: ReadonlySet<string>,
) {
  const { program } = parseSource(text)
  return [...identifierNames(text)].flatMap((name): readonly Need[] => {
    const from = source.get(name)
    const to = target.get(name)
    if (from === undefined || (to !== undefined && isSameBinding(from, to))) return []
    if (from.kind === 'statement' && retired.has(from.key)) return []
    const reads = readsOf(program, name)
    // A key or a member of that name reads nothing.
    if (reads?.length === 0) return []
    if (to === undefined) return from.kind === 'import' ? [{ name, binding: from, reads: [] }] : []
    return from.kind === 'import' && reads !== undefined
      ? [{ name, binding: from, reads }]
      : [{ name, binding: undefined, reads: [] }]
  })
}

/** An import of what `binding` imports, under the name `local`. */
function aliasedImport(binding: ImportBinding, local: string, code: string) {
  const { decl, specifier } = binding
  const kind = decl.importKind === 'type' ? 'import type ' : 'import '
  const from = textOf(code, decl.source)
  if (specifier.type === 'ImportDefaultSpecifier') return `${kind}${local} from ${from}`
  if (specifier.type === 'ImportNamespaceSpecifier') return `${kind}* as ${local} from ${from}`
  const type = specifier.importKind === 'type' ? 'type ' : ''
  return `${kind}{${type}${textOf(code, specifier.imported)} as ${local}} from ${from}`
}

/**
 * Carries into `code` what the user wrote in `existingCode` for the procedures `code` still
 * has as stubs (handler, `.use()` middleware, calls after `.handler(...)`), with the
 * imports they refer to that `code` does not bind yet. A procedure `code` already
 * implements keeps its own. For procedures that moved from another handler file, as the
 * files written before kebab case do: `code` is the file of their resource, merged with its
 * own existing file first. `managed` lists the project modules whose imports the generator owns.
 *
 * A name the carried code reads keeps what it read: one `code` binds otherwise is imported
 * under a name of its own (`read` of `../summary` as `read2`, beside `read` of `../list`), and
 * its reads are renamed. A procedure whose names cannot be kept so (a statement of
 * `existingCode` reads, or one the carried code declares itself) is not carried, and is
 * named in `conflicts`, with the name, for the run to stop on before it writes a file.
 * `carried` names the procedures of `existingCode` that were, by their name there. A name
 * `existingCode` binds by a statement in `retired` (see {@link mergeProcedureFile}) is the one
 * `code` binds in its place. `errorCodes` holds the codes of the errors the generator writes
 * for each procedure, by its name in `code` ({@link generatedErrorCodes}): an `.errors()` is
 * read without them, in either file, as {@link mergeProcedureFile} writes it.
 */
export function mergeProcedureBodies(
  existingCode: string,
  code: string,
  managed: ReadonlySet<string> = new Set(),
  retired: readonly string[] = [],
  errorCodes: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): {
  readonly code: string
  readonly conflicts: readonly string[]
  readonly carried: readonly string[]
} {
  const existingFile = parse(existingCode)
  const file = parse(code)
  if (existingFile.errors.length > 0 || file.errors.length > 0) {
    return { code, conflicts: [], carried: [] }
  }
  const own = procedures(file)
  const matches = matchProcedures(procedures(existingFile), own)
  const sourceBindings = bindingsOf(existingFile)
  const targetBindings = bindingsOf(file)
  const taken = new Set([...identifierNames(existingCode), ...identifierNames(code)])
  // The name each import of `existingCode` that `code` binds otherwise comes under, by the
  // module and the name it imports: one for every procedure that reads it.
  const aliases = new Map<string, string>()
  const results = own.flatMap((procedure) => {
    const match = matches.get(procedure.name)
    if (match === undefined) return []
    const generated = errorCodes.get(procedure.name)
    const custom = extractCustomization(existingFile, match, generated)
    if (
      !hasUserCode(custom) ||
      findCall(procedure, 'handler') === undefined ||
      hasUserCode(extractCustomization(file, procedure, generated))
    ) {
      return []
    }
    const merged = mergeChain(file, procedure, custom)
    const needs = needsOf(merged, sourceBindings, targetBindings, new Set(retired.map(keyOf)))
    const imports = needs.flatMap((need): readonly CarriedImport[] => {
      if (need.binding === undefined) return []
      if (need.reads.length === 0) return [{ binding: need.binding, local: need.name, reads: [] }]
      const key = `${need.binding.decl.source.value}\0${importedName(need.binding.specifier)}`
      const local =
        aliases.get(key) ??
        Array.from({ length: taken.size + 2 }, (_, index) => `${need.name}${index + 2}`).find(
          (candidate) => !taken.has(candidate),
        )
      if (local === undefined) return []
      taken.add(local)
      aliases.set(key, local)
      return [{ binding: need.binding, local, reads: need.reads }]
    })
    // The reads of each renamed name, applied last first: names that differ never overlap.
    const text = imports
      .flatMap((entry) =>
        entry.reads.map((site) => ({
          site,
          text: site.isShorthand
            ? `${entry.binding.specifier.local.name}: ${entry.local}`
            : entry.local,
        })),
      )
      .toSorted((a, b) => b.site.start - a.site.start)
      .reduce(
        (renamed, edit) =>
          `${renamed.slice(0, edit.site.start)}${edit.text}${renamed.slice(edit.site.end)}`,
        merged,
      )
    return [
      {
        name: match.name,
        statement: procedure.statement,
        text,
        imports,
        conflicts: needs
          .filter((need) => need.binding === undefined)
          .map((need) => `${match.name} reads ${need.name}`),
      },
    ]
  })
  const conflicts = results.flatMap((result) => result.conflicts)
  const moved = results.filter((result) => result.conflicts.length === 0)
  const carried = moved.map((result) => result.name)
  if (moved.length === 0) return { code, conflicts, carried }
  const carriedImports = moved.flatMap((result) => result.imports)
  const targetImports = importsOf(file)
  // The first import of each module of `code` that takes named specifiers.
  const joinable = new Map(
    targetImports
      .filter(
        (decl) =>
          decl.importKind !== 'type' &&
          decl.specifiers.every((specifier) => specifier.type !== 'ImportNamespaceSpecifier'),
      )
      .toReversed()
      .map((decl) => [decl.source.value, decl] as const),
  )
  // What is carried under its own name: a named specifier of a module the generator owns
  // joins the import of that module `code` has, as the next run would write it; any other
  // comes as `existingCode` writes it.
  const plain = carriedImports.filter((entry) => entry.local === entry.binding.specifier.local.name)
  const isJoining = (entry: (typeof plain)[number]) =>
    entry.binding.specifier.type === 'ImportSpecifier' &&
    entry.binding.decl.importKind !== 'type' &&
    isOwnedModule(entry.binding.decl.source.value, managed) &&
    joinable.has(entry.binding.decl.source.value)
  const joins = Map.groupBy(plain.filter(isJoining), (entry) => entry.binding.decl.source.value)
  const apart = new Set(
    plain.filter((entry) => !isJoining(entry)).map((entry) => entry.binding.specifier),
  )
  const imports = [
    ...importsOf(existingFile).flatMap(
      (decl) =>
        importOf(
          existingFile,
          decl,
          new Set(
            decl.specifiers
              .filter((specifier) => apart.has(specifier))
              .map((specifier) => specifier.local.name),
          ),
        ) ?? [],
    ),
    ...new Set(
      carriedImports
        .filter((entry) => entry.local !== entry.binding.specifier.local.name)
        .map((entry) => aliasedImport(entry.binding, entry.local, existingCode)),
    ),
  ]
  const body = moved
    .toSorted((a, b) => b.statement.start - a.statement.start)
    .reduce(
      (text, entry) =>
        `${text.slice(0, entry.statement.start)}${entry.text}${text.slice(entry.statement.end)}`,
      code,
    )
  const end = targetImports.at(-1)?.end
  const inserted =
    imports.length === 0
      ? body
      : end === undefined
        ? `${imports.join('\n')}\n\n${body}`
        : `${body.slice(0, end)}\n${imports.join('\n')}${body.slice(end)}`
  // The imports of `code` come before what was inserted, so their positions still hold.
  const joined = [...joins]
    .flatMap(([from, entries]) => {
      const decl = joinable.get(from)
      return decl === undefined ? [] : [{ decl, entries }]
    })
    .toSorted((a, b) => b.decl.start - a.decl.start)
    .reduce(
      (text, { decl, entries }) =>
        `${text.slice(0, decl.start)}${
          importOf(
            file,
            decl,
            new Set(decl.specifiers.map((specifier) => specifier.local.name)),
            entries.map((entry) => textOf(existingCode, entry.binding.specifier)),
          ) ?? importText(code, decl)
        }${text.slice(decl.end)}`,
      inserted,
    )
  // What only the procedures the carried ones took the place of read goes with them: the
  // generated `os`, say, once the procedure starts from a builder of the user's.
  return { code: pruneImports(parse(joined), managed), conflicts, carried }
}

/**
 * The code of `source` without what nothing reads of its imports of a module the generator
 * owns (`managed` lists the project modules it does): a declaration left with no specifier
 * goes with its line break, and a side-effect import stays.
 */
function pruneImports(source: Source, managed: ReadonlySet<string>) {
  if (source.errors.length > 0) return source.code
  const imports = importsOf(source)
  // The code with each import blanked out, so that only what reads a name is left of it.
  const rest = imports.reduce(
    (text, decl) =>
      `${text.slice(0, decl.start)}${' '.repeat(decl.end - decl.start)}${text.slice(decl.end)}`,
    source.code,
  )
  const read = identifierNames(rest)
  return imports.toReversed().reduce((text, decl) => {
    if (
      !isOwnedModule(decl.source.value, managed) ||
      decl.specifiers.every((specifier) => read.has(specifier.local.name))
    ) {
      return text
    }
    const kept = importOf(source, decl, read)
    if (kept !== undefined) return `${text.slice(0, decl.start)}${kept}${text.slice(decl.end)}`
    const lineEnd = text.indexOf('\n', decl.end)
    return `${text.slice(0, decl.start)}${text.slice(lineEnd === -1 ? decl.end : lineEnd + 1)}`
  }, source.code)
}

/** Code as it reads whatever its formatting: its text without whitespace and `;`. */
function keyOf(text: string) {
  return text.replaceAll(/[\s;]/gu, '')
}

/** A statement as it reads whatever its formatting (see {@link keyOf}). */
function statementKey(source: Source, statement: Program['body'][number]) {
  return keyOf(textOf(source.code, statement))
}

function isSameCustomization(a: Customization, b: Customization) {
  return (
    // A handler whose head is the generator's is the same whatever that head reads now.
    (a.handler?.body ?? a.handler?.text) === (b.handler?.body ?? b.handler?.text) &&
    a.postHandler === b.postHandler &&
    a.root === b.root &&
    a.calls.length === b.calls.length &&
    a.calls.every(
      (call, index) =>
        call.text === b.calls[index]?.text && call.beforeMethod === b.calls[index].beforeMethod,
    )
  )
}

/**
 * Whether nothing of `existingCode` is lost once it is deleted: it parses, it holds nothing
 * but imports, procedures and what the generator writes beside them in `codes`
 * (`const os = implement(contract)`) or wrote before (`retired`, see
 * {@link mergeProcedureFile}), and what the user wrote for each procedure is in one
 * of `codes` (carried there by {@link mergeProcedureBodies}, which names them in
 * `carried`: one whose reads it renamed reads otherwise there). A stub is no one's code. Any
 * other statement (a helper, a constant) is the user's and cannot be carried, and neither
 * can an implementation of a procedure that `codes` implement otherwise. An `.errors()` is
 * read without the codes `errorCodes` gives the procedure of `codes` (see
 * {@link mergeProcedureBodies}): the generator writes those.
 */
export function isCarriedWhole(
  existingCode: string,
  codes: readonly string[],
  carried: ReadonlySet<string> = new Set(),
  retired: readonly string[] = [],
  errorCodes: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
) {
  const existingFile = parse(existingCode)
  if (existingFile.errors.length > 0) return false
  const files = codes.map(parse)
  const existingProcedures = procedures(existingFile)
  // What each of `codes` holds for a procedure of the existing file, by the name it has there,
  // and the codes of the errors the generator writes for it.
  const held = new Map(
    files.flatMap((file) => {
      const own = procedures(file)
      const matches = matchProcedures(existingProcedures, own)
      return own.flatMap((procedure) => {
        const match = matches.get(procedure.name)
        const errors = errorCodes.get(procedure.name)
        return match === undefined
          ? []
          : [
              [
                match.name,
                { custom: extractCustomization(file, procedure, errors), errors },
              ] as const,
            ]
      })
    }),
  )
  const generated = new Set([
    ...files.flatMap((file) =>
      file.program.body
        .filter(
          (statement) =>
            statement.type !== 'ImportDeclaration' && procedureOf(statement) === undefined,
        )
        .map((statement) => statementKey(file, statement)),
    ),
    ...retired.map(keyOf),
  ])
  return existingFile.program.body.every((statement) => {
    if (statement.type === 'ImportDeclaration') return true
    if (generated.has(statementKey(existingFile, statement))) return true
    const procedure = procedureOf(statement)
    if (procedure === undefined || findCall(procedure, 'handler') === undefined) return false
    const holding = held.get(procedure.name)
    const custom = extractCustomization(existingFile, procedure, holding?.errors)
    if (!hasUserCode(custom) || carried.has(procedure.name)) return true
    return holding !== undefined && isSameCustomization(custom, holding.custom)
  })
}

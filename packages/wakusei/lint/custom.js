// Repo-specific convention plugin (an oxlint JS plugin using the alpha ESLint-compatible API).
// It reads the meaning of an initializer from the AST, which a glob cannot express. The rules
// are those of nakita628/hono-takibi's plugin (the structural half of nakita628/hekireki's),
// kept to the ones this package can actually hold, and three of its own (`no-single-use-type`,
// `no-import-alias`, `utils-self-contained`):
//   custom/effect-gen-return   every `Effect.gen` is written as
//                              `function name(...) { return Effect.gen(function* () { ... }) }`
//                              (a trailing `.pipe(...)` is allowed for scoping / recovery)
//   custom/no-effect-fn        `Effect.fn` / `Effect.fnUntraced` never appear — the shape above is
//                              the one way to write an Effect-returning function
//   custom/no-effect-flatmap   `Effect.flatMap` / `Effect.andThen` never appear — control flow is
//                              written as straight-line `Effect.gen`
//   custom/function-declaration a module-level function is a `function` declaration, not an
//                              anonymous function bound to a const (an annotated const keeps its
//                              contextual type and is allowed)
//   custom/no-single-use-wrapper a private module-level function that returns one short
//                              expression and is named in one place is written where it is used. A comment
//                              above it, a type guard and an Effect program each keep it
//   custom/no-single-use-type  a private type alias of one short line that is named in one place is
//                              written where it is used; a comment above it keeps it
//   custom/no-import-alias     a module-level constant does not rename an import
//                              (`const layer = NodeFileSystem.layer`): the import is named
//                              where it is used
//   custom/no-empty-string-fallback `value ?? ''` never appears: a missing value stays missing, and is
//                              asked for where it is read (nakita628/hakodate-developer-conference-2026's)
//   custom/predicate-is-name   a pure boolean predicate reads as a question: `is*`,
//                              `has*` or `can*`
//   custom/no-effect-run       `Effect.runPromise` and friends appear only where the program
//                              meets a world that is not an Effect — the Vite plugin's hooks and
//                              the tests. Everywhere else an Effect is a value that is
//                              returned, so it stays composable and its requirements stay visible
//   custom/effect-promise-import `Effect.promise` only wraps a dynamic `import()`. Anywhere else
//                              it turns a rejection into a defect, which walks past `catch`,
//                              `orElse` and `mapError` alike; `Effect.tryPromise` is the one that
//                              puts the failure in the error channel
//   custom/type-pascal-case    a `type` alias is PascalCase
//   custom/identifier-case     a variable, a parameter and a function are camelCase, PascalCase
//                              or UPPER_SNAKE_CASE: no snake_case and no stray underscores
//   custom/no-undeclared-dependency a bare specifier in `src` names a `dependency` or a
//                              `peerDependency` of package.json. oxlint has no
//                              `import/no-extraneous-dependencies`; without this a
//                              `devDependency` reaching shipped code passes every check here
//                              and fails at the consumer's first import
//   custom/no-partial-assertion a test compares the whole value. The asymmetric matchers
//                              (`expect.stringContaining`, `expect.objectContaining`, ...) bring
//                              a partial comparison back inside `toStrictEqual`, and
//                              `expect(code.includes('x')).toBe(true)` is `toContain` spelled as
//                              a boolean; `jest/no-restricted-matchers` sees neither
//   custom/no-dangling-doc-reference a comment that names a Markdown file (`README.md`,
//                              `packages/wakusei/README.md`) names one that exists, beside the
//                              file or in a directory above it up to the repository root. A
//                              reason that points at a document nobody can open is no reason
//   custom/utils-self-contained a module of `src/utils` holds functions that stand alone: it
//                              imports nothing, it declares nothing at its top level but
//                              exported functions (no constant, no private function), and no
//                              function of it reads another. A function that needs a constant
//                              or another function belongs in `src/helper`
//
// Tests are exempt from the structural rules: a test arranges and asserts imperatively when that
// is the clearest way to spell the fixture out. `no-partial-assertion` is the one rule that
// reads only tests.
import { existsSync } from 'node:fs'
import { builtinModules } from 'node:module'
import path from 'node:path'

import MANIFEST from '../package.json' with { type: 'json' }

const TEST_FILE = /\.test\.tsx?$/u
const SHIPPED_FILE = /(^|\/)src\//u
// camelCase, PascalCase or UPPER_SNAKE_CASE. A leading `_` marks a binding that is taken out
// of a rest pattern and not read, and a leading `$` is how OpenAPI spells `$ref`.
const IDENTIFIER_CASE =
  /^[_$]?(?:[a-z][A-Za-z0-9]*|[A-Z][A-Za-z0-9]*|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)?$/u
const DECLARED = new Set([
  ...Object.keys(MANIFEST.dependencies),
  ...Object.keys(MANIFEST.peerDependencies ?? {}),
  ...Object.keys(MANIFEST.optionalDependencies ?? {}),
])
const BUILTINS = new Set(builtinModules)
const PREDICATE_PREFIX = /^(is|has|can)[A-Z]/u
const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/u
const EFFECT_RUNNERS = new Set([
  'runPromise',
  'runPromiseExit',
  'runSync',
  'runSyncExit',
  'runFork',
  'runCallback',
])
// The lines a returned expression may span and still be a step to write where it is used.
// A longer one is a function of its own, even when it is one `return`.
const WRAPPER_MAX_LINES = 3
const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
])

// `expect.<name>(...)`: each matches a value it has only partly seen.
const ASYMMETRIC_MATCHERS = new Set([
  'stringContaining',
  'stringMatching',
  'objectContaining',
  'arrayContaining',
  'any',
  'anything',
])
// `expect(value.<name>(...))`: each asks a question about part of the value.
const PARTIAL_QUESTIONS = new Set([
  'includes',
  'some',
  'every',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'indexOf',
  'lastIndexOf',
  'startsWith',
  'endsWith',
  'match',
  'matchAll',
  'search',
  'test',
  'has',
])

function filenameOf(context) {
  return context.filename ?? context.getFilename?.() ?? ''
}

function isTestPath(filename) {
  return TEST_FILE.test(filename)
}

// A Markdown file named in prose: `README.md`, `../../README.md`, `packages/wakusei/README.md`.
// URLs are taken out first: the page a link names is not a file of this repository.
const URL_IN_TEXT = /\bhttps?:\/\/\S+/gu
const MARKDOWN_REFERENCE = /(?<![\w./-])((?:\.{1,2}\/)?[\w-]+(?:\/[\w.-]+)*\.md)(?![\w-])/gu

// The directories a reference may be read against: the file's own and every one above it,
// up to the repository root (the first directory holding `.git`).
function searchDirectoriesOf(filename) {
  const directories = []
  let directory = path.dirname(path.resolve(filename))
  for (;;) {
    directories.push(directory)
    const parent = path.dirname(directory)
    // oxlint-disable-next-line node/no-sync -- a rule visitor is synchronous; oxlint cannot await it
    if (existsSync(path.join(directory, '.git')) || parent === directory) return directories
    directory = parent
  }
}

function effectMember(node) {
  return node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'Effect' &&
    node.property.type === 'Identifier'
    ? node.property.name
    : null
}

/**
 * Whether an expression is a dynamic `import()`, or a `Promise.all([...])` of them.
 *
 * Those are the promises that cannot reject for a reason the program could answer: the
 * module is a sibling in the same bundle, so a failure is a broken install, not a case.
 */
function isDynamicImport(node) {
  if (!node) return false
  if (node.type === 'ImportExpression') return true
  if (node.type !== 'CallExpression') return false
  const isPromiseAll =
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'Promise' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'all'
  if (!isPromiseAll) return false
  const [list] = node.arguments
  return (
    list?.type === 'ArrayExpression' &&
    list.elements.length > 0 &&
    list.elements.every(isDynamicImport)
  )
}

/** The package a bare specifier names: `@scope/name/sub` is `@scope/name`, `name/sub` is `name`. */
function packageOf(specifier) {
  const segments = specifier.split('/')
  return specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]
}

/** Every identifier a binding pattern declares. */
function bindingsOf(pattern) {
  if (!pattern) return []
  if (pattern.type === 'Identifier') return [pattern]
  if (pattern.type === 'AssignmentPattern') return bindingsOf(pattern.left)
  if (pattern.type === 'RestElement') return bindingsOf(pattern.argument)
  if (pattern.type === 'TSParameterProperty') return bindingsOf(pattern.parameter)
  if (pattern.type === 'ArrayPattern') return pattern.elements.flatMap(bindingsOf)
  if (pattern.type === 'ObjectPattern') {
    return pattern.properties.flatMap((property) =>
      bindingsOf(property.type === 'RestElement' ? property : property.value),
    )
  }
  return []
}

function enclosingFunction(node) {
  if (!node) return null
  return FUNCTION_TYPES.has(node.type) ? node : enclosingFunction(node.parent)
}

// `Effect.gen(...)` may be followed by `.pipe(...)` calls; return the outermost call of that chain.
function outermostPipe(node) {
  const parent = node.parent
  if (
    parent?.type === 'MemberExpression' &&
    parent.object === node &&
    parent.property.type === 'Identifier' &&
    parent.property.name === 'pipe' &&
    parent.parent?.type === 'CallExpression' &&
    parent.parent.callee === parent
  ) {
    return outermostPipe(parent.parent)
  }
  return node
}

/** The partial question an `expect(...)` argument asks, if it asks one: `includes`, `some`, ... */
function partialQuestionOf(node) {
  if (!node) return null
  if (node.type === 'ChainExpression') return partialQuestionOf(node.expression)
  if (node.type === 'UnaryExpression') return partialQuestionOf(node.argument)
  if (node.type === 'LogicalExpression') {
    return partialQuestionOf(node.left) ?? partialQuestionOf(node.right)
  }
  if (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.property.type === 'Identifier' &&
    PARTIAL_QUESTIONS.has(node.callee.property.name)
  ) {
    return node.callee.property.name
  }
  return null
}

// A function whose every `return` yields a boolean literal or a comparison — the shape a
// predicate has before anyone gives it a name.
function returnsBoolean(node) {
  if (node.type === 'ArrowFunctionExpression' && node.body.type !== 'BlockStatement') {
    return isBooleanExpression(node.body)
  }
  const body = node.body
  if (body?.type !== 'BlockStatement') return false
  const returns = body.body.filter((statement) => statement.type === 'ReturnStatement')
  return returns.length > 0 && returns.every((statement) => isBooleanExpression(statement.argument))
}

function isBooleanExpression(node) {
  if (!node) return false
  if (node.type === 'Literal') return typeof node.value === 'boolean'
  if (node.type === 'UnaryExpression') return node.operator === '!'
  if (node.type === 'BinaryExpression') {
    return ['===', '!==', '==', '!=', '<', '<=', '>', '>=', 'instanceof', 'in'].includes(
      node.operator,
    )
  }
  if (node.type === 'LogicalExpression') {
    return isBooleanExpression(node.left) && isBooleanExpression(node.right)
  }
  return false
}

// The call a `.pipe(...)` chain starts from: `Effect.gen(...).pipe(a).pipe(b)` is `Effect.gen(...)`.
function pipeSource(node) {
  return node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.property.name === 'pipe'
    ? pipeSource(node.callee.object)
    : node
}

// Whether an identifier names a binding, not a member or a key that happens to be spelled alike.
function isBindingReference(node) {
  const { parent } = node
  if (parent.type === 'FunctionDeclaration' && parent.id === node) return false
  if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) {
    return false
  }
  return !(parent.type === 'Property' && parent.key === node && !parent.shorthand)
}

const UTILS_FILE = /(^|\/)src\/utils\//u

/** The function a top-level statement declares, when it is `export function name() {}`. */
function exportedFunctionOf(statement) {
  return statement.type === 'ExportNamedDeclaration' &&
    statement.declaration?.type === 'FunctionDeclaration' &&
    statement.declaration.id !== null
    ? statement.declaration
    : undefined
}

/**
 * The identifiers under `node` that read a binding: the name of a property (`value.name`,
 * `{ name: 1 }`) is no reference to a function of that name.
 */
function referencesIn(node) {
  if (node === null || typeof node !== 'object') return []
  if (Array.isArray(node)) return node.flatMap(referencesIn)
  if (node.type === 'Identifier') return [node]
  return Object.entries(node).flatMap(([key, child]) =>
    key === 'parent' ||
    (key === 'property' && node.type === 'MemberExpression' && !node.computed) ||
    (key === 'key' && node.type === 'Property' && !node.computed && !node.shorthand)
      ? []
      : referencesIn(child),
  )
}

const utilsSelfContained = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'A module of src/utils holds functions that depend on no import, no constant and no other function',
    },
    schema: [],
  },
  create(context) {
    const filename = context.filename ?? ''
    if (!UTILS_FILE.test(filename.replaceAll('\\', '/')) || TEST_FILE.test(filename)) return {}
    return {
      Program(program) {
        const functions = program.body.flatMap((statement) => exportedFunctionOf(statement) ?? [])
        const names = new Set(functions.map((declaration) => declaration.id.name))
        for (const statement of program.body) {
          if (statement.type === 'ImportDeclaration') {
            context.report({
              node: statement,
              message: `utils imports nothing, a constant included: a function that needs \`${statement.source.value}\` belongs in src/helper.`,
            })
          } else if (exportedFunctionOf(statement) === undefined) {
            context.report({
              node: statement,
              message:
                'utils declares exported functions only: a constant or a private function is a dependency, so what needs it belongs in src/helper.',
            })
          }
        }
        for (const declaration of functions) {
          const caller = declaration.id.name
          for (const reference of referencesIn([declaration.params, declaration.body])) {
            if (reference.name !== caller && names.has(reference.name)) {
              context.report({
                node: reference,
                message: `\`${caller}\` reads \`${reference.name}\`: a function of utils depends on no other function. Move \`${caller}\` to src/helper.`,
              })
            }
          }
        }
      },
    }
  },
}

const plugin = {
  meta: { name: 'custom' },
  rules: {
    // Purpose: keep `src/utils` to functions that stand alone, each with one job and nothing
    //          to bring along. What needs a constant or another function is a helper.
    // NG:      import { HTTP_METHODS } from '../constants/index.js'
    // NG:      const WORD_BREAK = /[^A-Za-z0-9]+/gu
    // NG:      export function toHandlerName(path: string) { return `${toKebabCase(path)}Handler` }
    // OK:      export function toKebabCase(segment: string) { return segment.replaceAll(...) }
    'utils-self-contained': utilsSelfContained,
    // Purpose: keep every Effect program in one shape: the return value of a named function.
    // NG:      const load = (path: string) => Effect.gen(function* () { ... })
    // NG:      yield* Effect.all([Effect.gen(function* () { ... })])
    // OK:      function load(path: string) { return Effect.gen(function* () { ... }) }
    // OK:      function load(path: string) { return Effect.gen(function* () { ... }).pipe(Effect.scoped) }
    'effect-gen-return': {
      meta: {
        docs: {
          description:
            'Effect.gen is written as `function name() { return Effect.gen(function* () { ... }) }`',
        },
      },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          CallExpression(node) {
            if (effectMember(node.callee) !== 'gen') return
            const body = node.arguments[0]
            if (body?.type !== 'FunctionExpression' || !body.generator || body.id) {
              context.report({
                node,
                message:
                  'Write the generator inline and anonymous: `Effect.gen(function* () { ... })`.',
              })
              return
            }
            const outer = outermostPipe(node)
            const owner =
              outer.parent?.type === 'ReturnStatement' ? enclosingFunction(outer.parent) : null
            if (
              owner !== null &&
              (owner.type === 'FunctionDeclaration' || owner.type === 'FunctionExpression')
            ) {
              return
            }
            context.report({
              node,
              message:
                'An Effect program is the return value of a `function`: `export function name(input) { return Effect.gen(function* () { ... }) }`. Neither a const-bound arrow nor an inline argument — the declaration names the program, and the reader finds every step under one `return`.',
            })
          },
        }
      },
    },
    // Purpose: keep one way to write an Effect-returning function, a declaration with a name.
    // NG:      const load = Effect.fn('load')(function* (path: string) { ... })
    // OK:      function load(path: string) { return Effect.gen(function* () { ... }) }
    'no-effect-fn': {
      meta: { docs: { description: 'Effect.fn / Effect.fnUntraced never appear' } },
      create(context) {
        return {
          MemberExpression(node) {
            const name = effectMember(node)
            if (name === 'fn' || name === 'fnUntraced') {
              context.report({
                node,
                message: `\`Effect.${name}\` hides the function behind a factory call. Write \`export function name(input) { return Effect.gen(function* () { ... }) }\` instead.`,
              })
            }
          },
        }
      },
    },
    // Purpose: `src/context` is the one place a `Context` service is declared. Anywhere else a
    //          function is given what it needs as an argument, or reads a service of that layer.
    // NG:      import { Context, Effect } from 'effect'             // outside src/context
    // NG:      import * as Context from 'effect/Context'
    // OK:      function fmt(input: string, config: FormatConfig) { ... }
    // OK:      const write = yield* WriteOptions                    // from '../context/index.js'
    'no-effect-context': {
      meta: { docs: { description: '`Context` of effect is imported only in `src/context`' } },
      create(context) {
        return {
          ImportDeclaration(node) {
            const source = node.source.value
            const named =
              source === 'effect' &&
              node.specifiers.some(
                (specifier) =>
                  specifier.type === 'ImportSpecifier' && specifier.imported.name === 'Context',
              )
            if (named || source === 'effect/Context') {
              context.report({
                node,
                message:
                  'A `Context` service is declared in `src/context` only. Take the value as a parameter, or read a service of that layer.',
              })
            }
          },
        }
      },
    },
    // Purpose: keep control flow straight-line in `Effect.gen`, not one closure deep.
    // NG:      return readFile(path).pipe(Effect.flatMap((text) => parse(text)))
    // OK:      const text = yield* readFile(path)
    //          return yield* parse(text)
    'no-effect-flatmap': {
      meta: {
        docs: {
          description: 'Effect.flatMap/andThen never appear — write straight-line Effect.gen',
        },
      },
      create(context) {
        return {
          MemberExpression(node) {
            const name = effectMember(node)
            if (name === 'flatMap' || name === 'andThen') {
              context.report({
                node,
                message: `\`Effect.${name}\` buries the control flow one closure deep. Write the step as a plain \`yield*\` inside \`Effect.gen\`, with failures as early-return guards.`,
              })
            }
          },
        }
      },
    },
    // Purpose: make a module-level function a named declaration: it hoists and shows up by
    //          name in stack traces. A const with a type annotation keeps its contextual type.
    // NG:      const toKey = (name: string) => name.toLowerCase()
    // OK:      function toKey(name: string) { return name.toLowerCase() }
    // OK:      const handler: RouteHandler<typeof route> = async (c) => c.json({})
    'function-declaration': {
      meta: { docs: { description: 'module-level functions are function declarations' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          Program(node) {
            for (const statement of node.body) {
              const declaration =
                statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
              if (declaration?.type !== 'VariableDeclaration') continue
              for (const declarator of declaration.declarations) {
                if (declarator.id.type !== 'Identifier' || declarator.id.typeAnnotation) continue
                const type = declarator.init?.type
                if (type !== 'ArrowFunctionExpression' && type !== 'FunctionExpression') continue
                context.report({
                  node: declarator.id,
                  message: `Declare \`${declarator.id.name}\` as \`function ${declarator.id.name}(...) { ... }\`. A named declaration reads as what it is, hoists, and shows up by name in stack traces; an anonymous function bound to a const is only warranted when the const carries a contextual type annotation.`,
                })
              }
            }
          },
        }
      },
    },
    // Purpose: keep a step that is one short expression where it is used. A private function
    //          that returns three lines or fewer and is named in one place gives the reader a
    //          jump and nothing else.
    //          A comment above it says why it has a name, a type guard narrows only as a
    //          function, and an Effect program is a named function by `effect-gen-return`.
    // NG:      function makeFullPath(base: string, path: string) { return `${base}${path}` }
    //          const fullPath = makeFullPath(options.basePath, samplePath)
    // OK:      const fullPath = `${options.basePath}${samplePath}`
    // OK:      /** Headers curl sets by itself. */
    //          function isReservedHeader(name: string) { return RESERVED.includes(name) }
    // OK:      function isParameter(value: unknown): value is Parameter { return isRecord(value) }
    // OK:      function load(path: string) { return Effect.gen(function* () { ... }) }
    'no-single-use-wrapper': {
      meta: {
        docs: {
          description: 'a short one-expression private function used once is written inline',
        },
      },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        const wrappers = new Map()
        const uses = new Map()
        return {
          Program(node) {
            for (const statement of node.body) {
              if (statement.type !== 'FunctionDeclaration' || !statement.id) continue
              const [only] = statement.body.body
              if (statement.body.body.length !== 1 || only.type !== 'ReturnStatement') continue
              if (!only.argument) continue
              const { start, end } = only.argument.loc
              if (end.line - start.line >= WRAPPER_MAX_LINES) continue
              if (statement.returnType?.typeAnnotation?.type === 'TSTypePredicate') continue
              const source = pipeSource(only.argument)
              if (source.type === 'CallExpression' && effectMember(source.callee) === 'gen') {
                continue
              }
              if (context.sourceCode.getCommentsBefore(statement).length > 0) continue
              wrappers.set(statement.id.name, statement.id)
            }
          },
          Identifier(node) {
            if (!isBindingReference(node)) return
            uses.set(node.name, (uses.get(node.name) ?? 0) + 1)
          },
          'Program:exit'() {
            for (const [name, id] of wrappers) {
              if (uses.get(name) !== 1) continue
              context.report({
                node: id,
                message: `\`${name}\` is one short expression and is used in one place: write the expression there. If the name says something the expression does not, say it in a comment above the function and it stays.`,
              })
            }
          },
        }
      },
    },
    // Purpose: keep an Effect a value that is returned; only a boundary (the Vite plugin's
    //          hooks, the tests) runs it.
    // NG:      const text = await Effect.runPromise(readFile(path))
    // OK:      return readFile(path)   // the caller decides when to run it
    'no-effect-run': {
      meta: { docs: { description: 'Effect runners appear only at a boundary' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          MemberExpression(node) {
            const name = effectMember(node)
            if (name === null || !EFFECT_RUNNERS.has(name)) return
            context.report({
              node,
              message: `\`Effect.${name}\` ends the program here. Return the Effect instead and let the caller run it — the only places that may run one are where an Effect meets something that is not one (the Vite plugin's hooks, the tests), and those are exempted by path.`,
            })
          },
        }
      },
    },
    // Purpose: keep a rejection in the error channel. `Effect.promise` turns it into a defect
    //          that `orElse`, `catch` and `mapError` walk past.
    // NG:      Effect.promise(() => fsp.readFile(path, 'utf-8'))
    // OK:      Effect.tryPromise({ try: () => fsp.readFile(path, 'utf-8'), catch: (cause) => ... })
    // OK:      Effect.promise(() => import('./sibling.js'))   // a bundled sibling cannot reject
    'effect-promise-import': {
      meta: { docs: { description: '`Effect.promise` only wraps a dynamic import' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          CallExpression(node) {
            if (effectMember(node.callee) !== 'promise') return
            const [thunk] = node.arguments
            const body = FUNCTION_TYPES.has(thunk?.type) ? thunk.body : null
            if (isDynamicImport(body)) return
            context.report({
              node,
              message:
                '`Effect.promise` promises the promise cannot reject: a rejection becomes a defect, which `orElse`, `catch` and `mapError` all walk straight past. Only a dynamic `import()` of a bundled sibling is that safe. Use `Effect.tryPromise` so the failure lands in the error channel.',
            })
          },
        }
      },
    },
    // Purpose: name every type alias the same way, so a type reads as a type.
    // NG:      type openAPIDocument = { ... }
    // OK:      type OpenAPIDocument = { ... }
    'type-pascal-case': {
      meta: { docs: { description: 'a type alias is PascalCase' } },
      create(context) {
        return {
          TSTypeAliasDeclaration(node) {
            if (!node.id || PASCAL_CASE.test(node.id.name)) return
            context.report({
              node: node.id,
              message: `Name the type \`${node.id.name}\` in PascalCase, the way every other type here is written.`,
            })
          },
        }
      },
    },
    // Purpose: keep one casing for bindings: no snake_case and no stray underscores.
    // NG:      const schema_name = toName(ref)
    // NG:      function load(path_: string) { ... }
    // OK:      const schemaName = toName(ref)
    // OK:      const UserSchema = z.object({})   // PascalCase for a schema or a class
    // OK:      const MAX_DEPTH = 10              // UPPER_SNAKE_CASE for a module constant
    'identifier-case': {
      meta: { docs: { description: 'bindings are camelCase, PascalCase or UPPER_SNAKE_CASE' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        function check(identifiers) {
          for (const identifier of identifiers) {
            if (IDENTIFIER_CASE.test(identifier.name)) continue
            context.report({
              node: identifier,
              message: `Name \`${identifier.name}\` in camelCase (PascalCase for a schema or a class, UPPER_SNAKE_CASE for a module constant). An underscore inside a name is the casing of another language, and one at either end promises a privacy JavaScript does not keep.`,
            })
          }
        }
        function checkFunction(node) {
          check([...(node.id ? [node.id] : []), ...node.params.flatMap(bindingsOf)])
        }
        return {
          VariableDeclarator(node) {
            check(bindingsOf(node.id))
          },
          FunctionDeclaration: checkFunction,
          FunctionExpression: checkFunction,
          ArrowFunctionExpression: checkFunction,
          CatchClause(node) {
            check(bindingsOf(node.param))
          },
        }
      },
    },
    // Purpose: make shipped code import only what a consumer has installed.
    // NG:      import { describe } from 'vite-plus/test'   // a devDependency, missing at the consumer
    // NG:      import fs from 'fs'                         // a Node built-in without `node:`
    // OK:      import { Effect } from 'effect'             // a dependency in package.json
    // OK:      import fs from 'node:fs'
    'no-undeclared-dependency': {
      meta: { docs: { description: 'shipped code imports only declared dependencies' } },
      create(context) {
        const filename = filenameOf(context)
        if (isTestPath(filename) || !SHIPPED_FILE.test(filename.replaceAll('\\', '/'))) return {}
        function check(source) {
          if (source?.type !== 'Literal' || typeof source.value !== 'string') return
          if (['.', '/', 'node:'].some((prefix) => source.value.startsWith(prefix))) return
          const name = packageOf(source.value)
          if (DECLARED.has(name)) return
          context.report({
            node: source,
            message: BUILTINS.has(name)
              ? `Import the Node built-in as \`node:${source.value}\`.`
              : `\`${name}\` is not a \`dependency\` or \`peerDependency\` of package.json, so it is not installed where this package is. Declare it, or keep the import out of \`src\`.`,
          })
        }
        return {
          ImportDeclaration(node) {
            check(node.source)
          },
          ExportNamedDeclaration(node) {
            check(node.source)
          },
          ExportAllDeclaration(node) {
            check(node.source)
          },
          ImportExpression(node) {
            check(node.source)
          },
        }
      },
    },
    // Purpose: make a test compare the whole value, so a regression in the rest cannot pass.
    // NG:      expect(code.includes('z.string()')).toBe(true)
    // NG:      expect(result).toStrictEqual(expect.objectContaining({ ok: true }))
    // OK:      expect(code).toBe("export const NameSchema = z.string()")
    'no-partial-assertion': {
      meta: { docs: { description: 'a test compares the whole value' } },
      create(context) {
        if (!isTestPath(filenameOf(context))) return {}
        return {
          CallExpression(node) {
            if (node.callee.type === 'Identifier' && node.callee.name === 'expect') {
              const question = partialQuestionOf(node.arguments[0])
              if (question) {
                context.report({
                  node,
                  message: `\`expect(value.${question}(...))\` checks one part of the value and lets a regression in the rest pass. Compare the whole value with toBe / toStrictEqual.`,
                })
              }
              return
            }
            const name =
              node.callee.type === 'MemberExpression' &&
              node.callee.object.type === 'Identifier' &&
              node.callee.object.name === 'expect' &&
              node.callee.property.type === 'Identifier'
                ? node.callee.property.name
                : null
            if (name && ASYMMETRIC_MATCHERS.has(name)) {
              context.report({
                node,
                message: `\`expect.${name}(...)\` matches a value it has only partly seen. Write the whole expected value out.`,
              })
            }
          },
        }
      },
    },
    // Purpose: keep a comment from pointing at a Markdown file that does not exist.
    // oxlint-disable-next-line custom/no-dangling-doc-reference -- the NG example names a missing file on purpose
    // NG:      // `as OpenAPI` is allowed (CLAUDE.md type safety #1).   <- no CLAUDE.md
    // OK:      // `as OpenAPI` is the single sanctioned cast in `src`.
    'no-dangling-doc-reference': {
      meta: { docs: { description: 'a comment names only Markdown files that exist' } },
      create(context) {
        const filename = filenameOf(context)
        return {
          Program() {
            const directories = searchDirectoriesOf(filename)
            for (const comment of context.sourceCode.getAllComments()) {
              const text = comment.value.replaceAll(URL_IN_TEXT, '')
              for (const [, reference] of text.matchAll(MARKDOWN_REFERENCE)) {
                if (
                  // oxlint-disable-next-line node/no-sync -- a rule visitor is synchronous; oxlint cannot await it
                  directories.some((directory) => existsSync(path.join(directory, reference)))
                ) {
                  continue
                }
                context.report({
                  loc: comment.loc,
                  message: `\`${reference}\` does not exist beside this file or in any directory above it. Write the reason out here, or name the document that holds it.`,
                })
              }
            }
          },
        }
      },
    },
    // Purpose: keep a type that is one short line where it is used. A private alias named in
    //          one place gives the reader a jump and nothing else. A comment above it says
    //          why it has a name, and it stays.
    // NG:      type Style = { readonly fullySpecified: boolean }
    //          function writeFile(path: string, style: Style) { ... }
    // OK:      function writeFile(path: string, style: { readonly fullySpecified: boolean }) { ... }
    'no-single-use-type': {
      meta: { docs: { description: 'a short private type used once is written inline' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        const aliases = new Map()
        const uses = new Map()
        return {
          Program(node) {
            for (const statement of node.body) {
              if (statement.type !== 'TSTypeAliasDeclaration') continue
              if (statement.typeParameters) continue
              const { start, end } = statement.typeAnnotation.loc
              if (end.line - start.line >= WRAPPER_MAX_LINES) continue
              if (context.sourceCode.getCommentsBefore(statement).length > 0) continue
              aliases.set(statement.id.name, statement.id)
            }
          },
          Identifier(node) {
            if (node.parent.type === 'TSTypeAliasDeclaration' && node.parent.id === node) return
            if (!isBindingReference(node)) return
            uses.set(node.name, (uses.get(node.name) ?? 0) + 1)
          },
          'Program:exit'() {
            for (const [name, id] of aliases) {
              if (uses.get(name) !== 1) continue
              context.report({
                node: id,
                message: `\`${name}\` is one short type and is used in one place: write the type there. If the name says something the type does not, say it in a comment above the alias and it stays.`,
              })
            }
          },
        }
      },
    },
    // Purpose: name a value of a package where it is used. A module-level constant that only
    //          renames an import is one more name for the same thing.
    // NG:      export const fileSystemLayer = NodeFileSystem.layer
    // OK:      Effect.provide(NodeFileSystem.layer)
    'no-import-alias': {
      meta: { docs: { description: 'a module-level constant does not rename an import' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          Program(node) {
            const imported = new Set(
              node.body.flatMap((statement) =>
                statement.type === 'ImportDeclaration'
                  ? statement.specifiers.map((specifier) => specifier.local.name)
                  : [],
              ),
            )
            for (const statement of node.body) {
              const declaration =
                statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
              if (declaration?.type !== 'VariableDeclaration') continue
              for (const declarator of declaration.declarations) {
                if (declarator.id.type !== 'Identifier' || declarator.id.typeAnnotation) continue
                let root = declarator.init
                while (root?.type === 'MemberExpression' && !root.computed) root = root.object
                if (root?.type !== 'Identifier' || !imported.has(root.name)) continue
                context.report({
                  node: declarator.id,
                  message: `\`${declarator.id.name}\` only renames \`${context.sourceCode.getText(declarator.init)}\`: write that where it is used.`,
                })
              }
            }
          },
        }
      },
    },
    // Purpose: keep a missing value missing. An empty string in its place hides the missing
    //          case behind whatever the receiver happens to do with an empty string.
    // NG:      const basePath = config.basePath ?? ''
    // OK:      const { basePath } = config
    'no-empty-string-fallback': {
      meta: { docs: { description: 'a missing value is not turned into an empty string' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          LogicalExpression(node) {
            if (node.operator !== '??') return
            if (node.right.type !== 'Literal' || node.right.value !== '') return
            context.report({
              node: node.right,
              message:
                "Do not replace a missing value with `''`. Ask for it where it is read (`value !== undefined`), or pass it on as it is so the receiver handles it by type.",
            })
          },
        }
      },
    },
    // Purpose: make a function that answers yes/no read as a question at the call site.
    // NG:      function nullable(schema: Schema) { return schema.nullable === true }
    // OK:      function isNullable(schema: Schema) { return schema.nullable === true }
    'predicate-is-name': {
      meta: { docs: { description: 'a pure boolean predicate reads as a question' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          FunctionDeclaration(node) {
            if (!node.id || PREDICATE_PREFIX.test(node.id.name) || !returnsBoolean(node)) return
            context.report({
              node: node.id,
              message: `\`${node.id.name}\` answers a yes/no question, so name it \`is\`/\`has\`/\`can\` — e.g. \`is${node.id.name[0].toUpperCase()}${node.id.name.slice(1)}\` — and the call site reads as the question it asks.`,
            })
          },
        }
      },
    },
  },
}

// oxlint-disable-next-line import/no-default-export -- oxlint loads a plugin through its default export
export default plugin

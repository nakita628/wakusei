import { defineConfig } from 'vite-plus'

// oxlint-disable-next-line import/no-default-export -- Vite resolves the config through its default export
export default defineConfig({
  pack: {
    // `wakusei` (the package root) is the config module; the CLI is its own file so that
    // importing `defineConfig` never starts the command. `./config` is an alias of the root.
    entry: {
      cli: './src/index.ts',
      index: './src/config/index.ts',
      'vite-plugin/index': './src/vite-plugin/index.ts',
    },
    format: 'esm',
    dts: true,
    // tsdown defaults to `.mjs` / `.d.mts` for node; `bin` and `exports` point at `.js` / `.d.ts`.
    outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
  },
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    // The core and CLI suites generate into temp dirs through process.chdir, which needs
    // per-file process isolation.
    pool: 'forks',
    // Parsing TypeSpec / OpenAPI and formatting real output under a parallel run is
    // contention, not a hung test.
    testTimeout: 30_000,
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.d.ts', '**/node_modules/**', '**/dist/**'],
      reporter: ['text', 'text-summary'],
    },
  },
  lint: {
    ignorePatterns: ['**/dist/**', 'out/**', 'tmp/**', 'tmp-*/**'],
    // Node-only package: declaring the runtime is what lets rules that resolve globals
    // (`no-undef`, `unicorn/prefer-global-this`) tell `process` apart from a typo.
    env: { node: true, es2024: true },
    // Setting `plugins` replaces oxlint's default list — restate the defaults, then add
    // import / promise / node / jsdoc, and jest for the tests: its rules read `describe` /
    // `it` / `expect` by name, which is how the tests call them through `vite-plus/test`, and
    // it has rules the vitest plugin has no counterpart of (`no-restricted-matchers`, `no-export`).
    plugins: ['typescript', 'unicorn', 'oxc', 'import', 'promise', 'node', 'jsdoc', 'jest'],
    // The repository conventions a glob cannot express (Effect program shape, function
    // declarations, predicate naming, what `src/utils` holds); see lint/custom.js.
    jsPlugins: ['./lint/custom.js'],
    options: {
      typeAware: true,
      typeCheck: true,
      // A rule that stops firing must have its `oxlint-disable` comment deleted with it.
      reportUnusedDisableDirectives: 'deny',
      // Nothing here is configured as a warning; a rule that defaults to `warn` must not
      // slip through `vp check` unnoticed.
      denyWarnings: true,
    },
    categories: {
      correctness: 'error',
      suspicious: 'error',
      perf: 'error',
    },
    // Strict by design: exceptions live next to the code as `oxlint-disable-next-line` with a
    // reason, never as `'off'` here. A rule that does not fit this codebase at all is left
    // out of the list entirely, with a comment where it would have gone saying why.
    //
    // Rules in the correctness / suspicious / perf categories are already errors via
    // `categories` above and are not restated; this list only adds rules from the
    // pedantic / style / restriction / nursery categories, which no category enables.
    rules: {
      // The tests (jest plugin). Codegen tests own a byte-for-byte contract: equality is strict,
      // a primitive is compared with toBe, and nothing is a snapshot — the expected text is in
      // the test, where a reviewer reads it. A test runs, is named once, and asserts
      // unconditionally.
      'jest/valid-expect': ['error', { maxArgs: 2 }],
      'jest/no-identical-title': 'error',
      'jest/no-disabled-tests': 'error',
      'jest/no-focused-tests': 'error',
      'jest/no-duplicate-hooks': 'error',
      'jest/no-test-return-statement': 'error',
      // A hook that sets up a directory or a server asserts that it did.
      'jest/no-standalone-expect': [
        'error',
        { additionalTestBlockFunctions: ['beforeAll', 'beforeEach', 'afterAll', 'afterEach'] },
      ],
      'jest/no-done-callback': 'error',
      'jest/no-export': 'error',
      'jest/no-alias-methods': 'error',
      'jest/prefer-to-be': 'error',
      'jest/prefer-strict-equal': 'error',
      'jest/prefer-to-have-length': 'error',
      'jest/prefer-equality-matcher': 'error',
      'jest/prefer-comparison-matcher': 'error',
      'jest/prefer-todo': 'error',
      'jest/no-restricted-matchers': [
        'error',
        {
          toMatchSnapshot: 'Write the expected value out with toBe / toStrictEqual.',
          toMatchInlineSnapshot: 'Write the expected value out with toBe / toStrictEqual.',
          toThrowErrorMatchingSnapshot: 'Name the error the call throws.',
          toThrowErrorMatchingInlineSnapshot: 'Name the error the call throws.',
          toEqual: 'Use toStrictEqual: toEqual passes on undefined properties and other classes.',
          // A matcher that checks part of a value lets a regression in the rest of it pass. The
          // rule matches the start of the chain, so `expect(x).not.toContain()` is
          // `not.toContain`: each matcher is restricted behind every modifier too.
          ...Object.fromEntries(
            Object.entries({
              toContain: 'Compare the whole value with toBe / toStrictEqual.',
              toContainEqual: 'Compare the whole value with toStrictEqual.',
              toMatch: 'Compare the whole string with toBe.',
              toMatchObject: 'Compare the whole object with toStrictEqual.',
              toHaveProperty: 'Compare the whole object with toStrictEqual.',
              toBeDefined: 'Compare with the value itself.',
              toBeTruthy: 'Compare with the value itself.',
              toBeFalsy: 'Compare with the value itself.',
            }).flatMap(([matcher, message]) =>
              ['', 'not.', 'resolves.', 'rejects.', 'resolves.not.', 'rejects.not.'].map(
                (modifier) => [`${modifier}${matcher}`, message],
              ),
            ),
          ),
        },
      ],
      // Purpose: keep `src/utils` to functions that stand alone, each with one job and nothing
      //          to bring along. What needs a constant or another function is a helper.
      // NG:      import { HTTP_METHODS } from '../constants/index.js'
      // NG:      const WORD_BREAK = /[^A-Za-z0-9]+/gu
      // NG:      export function toHandlerName(path: string) { return `${toKebabCase(path)}Handler` }
      // OK:      export function toKebabCase(segment: string) { return segment.replaceAll(...) }
      'custom/utils-self-contained': 'error',
      // Purpose: keep every Effect program in one shape: the return value of a named function.
      // NG:      const load = (path: string) => Effect.gen(function* () { ... })
      // NG:      yield* Effect.all([Effect.gen(function* () { ... })])
      // OK:      function load(path: string) { return Effect.gen(function* () { ... }) }
      // OK:      function load(path: string) { return Effect.gen(function* () { ... }).pipe(Effect.scoped) }
      'custom/effect-gen-return': 'error',
      // Purpose: keep one way to write an Effect-returning function, a declaration with a name.
      // NG:      const load = Effect.fn('load')(function* (path: string) { ... })
      // OK:      function load(path: string) { return Effect.gen(function* () { ... }) }
      'custom/no-effect-fn': 'error',
      // Purpose: `src/context` is the one place a `Context` service is declared. Anywhere else a
      //          function is given what it needs as an argument, or reads a service of that layer.
      // NG:      import { Context, Effect } from 'effect'             // outside src/context
      // NG:      import * as Context from 'effect/Context'
      // OK:      function fmt(input: string, config: FormatConfig) { ... }
      // OK:      const write = yield* WriteOptions                    // from '../context/index.js'
      'custom/no-effect-context': 'error',
      // Purpose: keep control flow straight-line in `Effect.gen`, not one closure deep.
      // NG:      return readFile(path).pipe(Effect.flatMap((text) => parse(text)))
      // OK:      const text = yield* readFile(path)
      //          return yield* parse(text)
      'custom/no-effect-flatmap': 'error',
      // Purpose: make a module-level function a named declaration: it hoists and shows up by
      //          name in stack traces. A const with a type annotation keeps its contextual type.
      // NG:      const toKey = (name: string) => name.toLowerCase()
      // OK:      function toKey(name: string) { return name.toLowerCase() }
      // OK:      const handler: RouteHandler<typeof route> = async (c) => c.json({})
      'custom/function-declaration': 'error',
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
      'custom/no-single-use-wrapper': 'error',
      // Purpose: make a function that answers yes/no read as a question at the call site.
      // NG:      function nullable(schema: Schema) { return schema.nullable === true }
      // OK:      function isNullable(schema: Schema) { return schema.nullable === true }
      // Purpose: keep a type that is one short line where it is used, as `no-single-use-wrapper`
      //          keeps an expression. A private alias named in one place gives the reader a
      //          jump and nothing else. A comment above it says why it has a name.
      // NG:      type Style = { readonly fullySpecified: boolean }
      //          function writeFile(path: string, style: Style) { ... }
      // OK:      function writeFile(path: string, style: { readonly fullySpecified: boolean }) { ... }
      // OK:      /** The alias a `#` `pathAlias` stands for. */
      //          type Alias = { readonly prefix: string; readonly directory: string }
      'custom/no-single-use-type': 'error',
      // Purpose: name a value of a package where it is used. A module-level constant that only
      //          renames an import is one more name for the same thing.
      // NG:      export const fileSystemLayer = NodeFileSystem.layer
      // OK:      Effect.provide(NodeFileSystem.layer)
      'custom/no-import-alias': 'error',
      // Purpose: keep a missing value missing. An empty string in its place hands the
      //          question to whoever reads it next, who can no longer tell the two apart.
      // NG:      const basePath = config.basePath ?? ''
      // OK:      const { basePath } = config   // and ask `basePath !== undefined` where it is read
      'custom/no-empty-string-fallback': 'error',
      'custom/predicate-is-name': 'error',
      // Purpose: make a test compare the whole value, so a regression in the rest cannot pass.
      // NG:      expect(code.includes('z.string()')).toBe(true)
      // NG:      expect(result).toStrictEqual(expect.objectContaining({ ok: true }))
      // OK:      expect(code).toBe("export const NameSchema = z.string()")
      'custom/no-partial-assertion': 'error',
      // `@internal` and friends are modifiers, so their text belongs to the description;
      // `check-tag-names` is what catches a tag that is merely misspelled.
      'jsdoc/empty-tags': 'error',
      'jsdoc/check-tag-names': 'error',
      // Purpose: keep an Effect a value that is returned; only a boundary (the Vite plugin's
      //          hooks, the tests) runs it.
      // NG:      const text = await Effect.runPromise(readFile(path))
      // OK:      return readFile(path)   // the caller decides when to run it
      'custom/no-effect-run': 'error',
      // Purpose: keep a rejection in the error channel. `Effect.promise` turns it into a defect
      //          that `orElse`, `catch` and `mapError` walk past.
      // NG:      Effect.promise(() => fsp.readFile(path, 'utf-8'))
      // OK:      Effect.tryPromise({ try: () => fsp.readFile(path, 'utf-8'), catch: (cause) => ... })
      // OK:      Effect.promise(() => import('./sibling.js'))   // a bundled sibling cannot reject
      'custom/effect-promise-import': 'error',
      // Purpose: name every type alias the same way, so a type reads as a type.
      // NG:      type openAPIDocument = { ... }
      // OK:      type OpenAPIDocument = { ... }
      'custom/type-pascal-case': 'error',
      // Purpose: keep a comment from pointing at a Markdown file that does not exist.
      // oxlint-disable-next-line custom/no-dangling-doc-reference -- the NG example names a missing file on purpose
      // NG:      // `as OpenAPI` is allowed (CLAUDE.md type safety #1).   <- no CLAUDE.md
      // OK:      // `as OpenAPI` is the single sanctioned cast in `src`.
      'custom/no-dangling-doc-reference': 'error',
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'no-param-reassign': ['error', { props: true }],
      'no-console': 'error',
      'no-plusplus': 'error',
      // `_tag` is Effect's discriminant on tagged errors and data types; every other
      // dangling underscore stays a smell.
      'no-underscore-dangle': ['error', { allow: ['_tag'] }],
      // Paired with `env: { node: true }` above, so `process` resolves and a typo does not.
      'no-undef': 'error',
      'typescript/no-explicit-any': 'error',
      'typescript/no-non-null-assertion': 'error',
      'typescript/consistent-type-imports': 'error',
      'typescript/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      'typescript/no-misused-promises': 'error',
      'typescript/require-await': 'error',
      'typescript/prefer-readonly': 'error',
      'typescript/prefer-nullish-coalescing': 'error',
      'typescript/switch-exhaustiveness-check': 'error',
      'typescript/no-unsafe-argument': 'error',
      'typescript/no-unsafe-assignment': 'error',
      'typescript/no-unsafe-member-access': 'error',
      'typescript/no-unsafe-call': 'error',
      'typescript/no-unsafe-return': 'error',
      'unicorn/no-array-for-each': 'error',
      'unicorn/prefer-array-some': 'error',
      'unicorn/prefer-spread': 'error',
      // Purpose: pass a list of arguments with spread, not `.apply()`.
      // NG:      Math.max.apply(null, lengths)
      // OK:      Math.max(...lengths)
      'prefer-spread': 'error',
      'unicorn/prefer-string-replace-all': 'error',
      'import/no-cycle': 'error',
      'import/no-duplicates': 'error',
      // Hardening beyond the defaults: rules below were verified to hold across
      // `src` before being turned on, so any new violation is a real regression.
      'no-new-func': 'error',
      'no-return-assign': 'error',
      'no-else-return': 'error',
      'no-lonely-if': 'error',
      'prefer-object-spread': 'error',
      'symbol-description': 'error',
      'typescript/no-deprecated': 'error',
      'typescript/restrict-plus-operands': 'error',
      'typescript/no-confusing-void-expression': 'error',
      'typescript/only-throw-error': 'error',
      'typescript/prefer-promise-reject-errors': 'error',
      'typescript/prefer-reduce-type-parameter': 'error',
      'typescript/prefer-includes': 'error',
      'typescript/prefer-string-starts-ends-with': 'error',
      'typescript/prefer-optional-chain': 'error',
      'typescript/use-unknown-in-catch-callback-variable': 'error',
      'typescript/return-await': 'error',
      'unicorn/no-await-expression-member': 'error',
      'unicorn/prefer-node-protocol': 'error',
      'unicorn/prefer-string-slice': 'error',
      'unicorn/prefer-at': 'error',
      'unicorn/explicit-length-check': 'error',
      'unicorn/throw-new-error': 'error',
      'import/no-default-export': 'error',
      'import/no-mutable-exports': 'error',
      'import/first': 'error',

      // --- Hardening beyond the enabled categories -------------------------
      // Everything below sits in `pedantic` / `style` / `restriction` / `nursery`,
      // which oxlint leaves off by default. The list mirrors the one in
      // nakita628/hono-takibi (and nakita628/hekireki before it); only rules reachable from
      // this codebase are named, so DOM rules are deliberately absent rather than enabled as
      // dead weight.

      // Escape hatches out of the type system, and the unsound types that survive `strict`.
      'typescript/ban-ts-comment': 'error',
      'typescript/prefer-ts-expect-error': 'error',
      'typescript/no-unsafe-function-type': 'error',
      'typescript/no-empty-object-type': 'error',
      'typescript/no-invalid-void-type': 'error',
      'typescript/no-non-null-asserted-nullish-coalescing': 'error',
      'typescript/non-nullable-type-assertion-style': 'error',
      'typescript/no-dynamic-delete': 'error',
      'typescript/strict-void-return': 'error',

      // Declaration style. `consistent-type-definitions: 'type'` locks in the repo-wide
      // `type X = {...}`; the default of this rule is the opposite ('interface'), so the
      // option is load-bearing, not decoration.
      'typescript/consistent-type-definitions': ['error', 'type'],
      'typescript/consistent-type-exports': 'error',
      'typescript/consistent-generic-constructors': 'error',
      'typescript/array-type': 'error',
      'typescript/method-signature-style': 'error',
      'typescript/no-inferrable-types': 'error',
      'typescript/dot-notation': 'error',
      'typescript/prefer-for-of': 'error',
      'typescript/prefer-find': 'error',
      'typescript/prefer-function-type': 'error',
      // ESM-only package: a `require` call would not survive the build.
      'typescript/no-require-imports': 'error',
      'typescript/no-import-type-side-effects': 'error',

      // Rejections and throws must carry an Error, or the CLI reports `[object Object]`
      // instead of an actionable message.
      'no-throw-literal': 'error',
      'unicorn/error-message': 'error',
      'unicorn/prefer-type-error': 'error',

      // Node / ESM hygiene.
      'unicorn/prefer-module': 'error',
      'unicorn/prefer-global-this': 'error',
      'unicorn/require-module-specifiers': 'error',
      // `unicorn/import-style` is deliberately absent: it wants `node:path` as a default
      // import, and `path` is a domain noun here (OpenAPI Path Item objects), so the
      // namespace shadows a local in nearly every file that needs it.
      'unicorn/prefer-export-from': 'error',
      'unicorn/prefer-import-meta-properties': 'error',
      // `no-abusive-eslint-disable` pairs with `reportUnusedDisableDirectives` above: a
      // suppression must name the rule it silences and must still be earning its place.
      'unicorn/no-abusive-eslint-disable': 'error',
      'unicorn/no-anonymous-default-export': 'error',

      // String and array work: this is what a codegen library does all day.
      'prefer-template': 'error',
      'no-useless-concat': 'error',
      'no-multi-str': 'error',
      'unicorn/consistent-template-literal-escape': 'error',
      'unicorn/consistent-existence-index-check': 'error',
      'unicorn/require-array-join-separator': 'error',
      'unicorn/prefer-negative-index': 'error',
      'unicorn/prefer-array-index-of': 'error',
      'unicorn/prefer-array-flat': 'error',
      'unicorn/prefer-object-from-entries': 'error',
      'unicorn/prefer-string-trim-start-end': 'error',
      'unicorn/prefer-code-point': 'error',
      'unicorn/prefer-native-coercion-functions': 'error',
      'unicorn/consistent-empty-array-spread': 'error',
      'unicorn/prefer-single-call': 'error',
      'unicorn/no-useless-collection-argument': 'error',
      'unicorn/no-useless-fallback-in-spread': 'error',
      'unicorn/no-unnecessary-array-flat-depth': 'error',
      'unicorn/no-magic-array-flat-depth': 'error',
      'unicorn/no-unnecessary-slice-end': 'error',
      'unicorn/no-length-as-slice-end': 'error',
      'unicorn/no-unreadable-array-destructuring': 'error',
      'unicorn/no-immediate-mutation': 'error',

      // Regex and numbers.
      'unicorn/prefer-regexp-test': 'error',
      'prefer-regex-literals': 'error',
      'require-unicode-regexp': 'error',
      'no-div-regex': 'error',
      'no-regex-spaces': 'error',
      'unicorn/prefer-number-properties': 'error',
      'unicorn/prefer-math-min-max': 'error',
      'unicorn/prefer-math-trunc': 'error',
      'unicorn/prefer-modern-math-apis': 'error',
      'unicorn/numeric-separators-style': 'error',
      'unicorn/no-zero-fractions': 'error',
      'unicorn/escape-case': 'error',
      'unicorn/no-hex-escape': 'error',
      radix: 'error',
      'prefer-numeric-literals': 'error',
      'prefer-exponentiation-operator': 'error',
      // `no-implicit-coercion` is deliberately absent: its fix rewrites `!!(a && b)` to
      // `Boolean(a && b)`, and TypeScript's aliased-condition narrowing (`const ok = !!(a && b)`
      // implying `a` and `b` later) does not survive the call form. The rule would trade a
      // real type guarantee for a stylistic one.
      'unicorn/no-typeof-undefined': 'error',

      // Control flow and declarations. `curly` is `multi-line` rather than `all` so the
      // guard-clause form (`if (!x) return null` on one line) stays legal, while a body
      // that wraps onto its own line must be braced.
      curly: ['error', 'multi-line'],
      'no-useless-return': 'error',
      'unicorn/no-lonely-if': 'error',
      'unicorn/prefer-logical-operator-over-ternary': 'error',
      'unicorn/prefer-default-parameters': 'error',
      'unicorn/no-object-as-default-parameter': 'error',
      'unicorn/no-unreadable-iife': 'error',
      'unicorn/no-useless-switch-case': 'error',
      'default-case-last': 'error',
      'default-param-last': 'error',
      'no-fallthrough': 'error',
      'no-case-declarations': 'error',
      'array-callback-return': 'error',
      'no-loop-func': 'error',
      'no-inner-declarations': 'error',
      'block-scoped-var': 'error',
      'init-declarations': 'error',
      'no-redeclare': 'error',
      'no-multi-assign': 'error',
      'no-sequences': 'error',
      'no-useless-assignment': 'error',
      'no-unreachable-loop': 'error',
      // Hoisted `function` declarations are safe to reference above their definition;
      // `const` / `class` are the TDZ hazard this rule is for.
      'no-use-before-define': ['error', { functions: false }],
      'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
      'arrow-body-style': 'error',
      'prefer-arrow-callback': 'error',
      'guard-for-in': 'error',
      'no-labels': 'error',
      'no-label-var': 'error',
      'no-extra-label': 'error',
      'no-lone-blocks': 'error',
      yoda: 'error',
      'no-self-compare': 'error',

      // Objects and globals.
      'object-shorthand': 'error',
      'operator-assignment': 'error',
      'prefer-object-has-own': 'error',
      'no-prototype-builtins': 'error',
      'no-object-constructor': 'error',
      'no-array-constructor': 'error',
      'no-new-wrappers': 'error',
      'unicorn/new-for-builtins': 'error',
      'prefer-rest-params': 'error',
      'no-implicit-globals': 'error',
      'no-extra-bind': 'error',
      'no-useless-computed-key': 'error',
      'unicorn/no-useless-promise-resolve-reject': 'error',
      'unicorn/prefer-structured-clone': 'error',
      'unicorn/prefer-optional-catch-binding': 'error',
      // The rule's default name is `error`; restating it keeps a stray `e` from
      // creeping back in.
      'unicorn/catch-error-name': ['error', { name: 'error' }],

      // Code injection surfaces (`eval` itself is already `correctness`).
      'no-script-url': 'error',
      'no-bitwise': 'error',
      // `void promise` is the marker `typescript/no-floating-promises` prescribes for a
      // deliberate fire-and-forget; `void 0` stays banned.
      'no-void': ['error', { allowAsStatement: true }],
      'no-empty': 'error',
      'no-empty-function': 'error',
      'unicode-bom': 'error',
      // `capIsNew: false`: Effect Schema's constructors are capitalized functions
      // (`Schema.Struct`, `Schema.Literals`) called without `new`. The other
      // half of the rule — `new` on a lowercase function — stays on.
      'new-cap': ['error', { capIsNew: false }],
      // A parked TODO is debt that belongs in an issue, not in the source.
      'no-warning-comments': 'error',
      // A `${...}` inside a single-quoted string is almost always a template literal
      // that lost its backticks — a real hazard when the product is emitted source.
      'no-template-curly-in-string': 'error',

      // promise / node rules sit outside the enabled categories, so the ones that matter
      // for an async Node CLI are named explicitly.
      'promise/param-names': 'error',
      'promise/valid-params': 'error',
      'promise/spec-only': 'error',
      'promise/no-new-statics': 'error',
      'promise/no-multiple-resolved': 'error',
      'promise/no-return-wrap': 'error',
      'promise/no-return-in-finally': 'error',
      'promise/no-nesting': 'error',
      'promise/no-promise-in-callback': 'error',
      'promise/no-callback-in-promise': 'error',
      'promise/catch-or-return': 'error',
      'promise/always-return': 'error',
      'promise/prefer-catch': 'error',
      // `promise/prefer-await-to-then` is deliberately absent: a hook of the Vite plugin cannot
      // await the program it starts, so it ends it with `.catch()`, which the rule matches.
      'node/no-exports-assign': 'error',
      'node/no-new-require': 'error',
      'node/no-mixed-requires': 'error',
      'node/global-require': 'error',
      'node/no-path-concat': 'error',
      'node/handle-callback-err': 'error',
      'node/callback-return': 'error',

      // Module graph. `extensions` keeps relative specifiers `.js`-suffixed, which
      // NodeNext resolution requires at runtime and `tsc` does not check.
      'import/extensions': ['error', 'always', { ignorePackages: true }],
      'import/export': 'error',
      'import/unambiguous': 'error',
      'import/no-commonjs': 'error',
      'import/no-named-default': 'error',
      // A namespace import hides which names a module takes from another. The modules of
      // `@effect/platform-node` are the exception: each is named for the service it provides
      // (`NodeFileSystem.layer`), which is how Effect's own code and documentation spell them.
      'import/no-namespace': ['error', { ignore: ['@effect/platform-node/*'] }],
      'import/no-unassigned-import': 'error',
      'import/no-named-as-default': 'error',
      'import/no-anonymous-default-export': 'error',
      'import/consistent-type-specifier-style': 'error',
      // Dependency hygiene. `import/no-extraneous-dependencies` is not implemented by oxlint;
      // `custom/no-undeclared-dependency` below does its work.
      'import/no-self-import': 'error',
      'import/no-absolute-path': 'error',
      'import/no-empty-named-blocks': 'error',
      // Naming: the identifiers a reader scans first.
      'no-shadow-restricted-names': 'error',
      'no-delete-var': 'error',
      // --- Second hardening pass --------------------------------------------
      // Every rule below was measured against `src` before being turned on: it either
      // held already, or the handful of sites it found were rewritten in the same change.

      // Module graph and dependencies. `custom/no-undeclared-dependency` stands in for
      // `import/no-extraneous-dependencies`, which oxlint does not implement: a bare
      // specifier in shipped code must be a `dependency` or `peerDependency` of
      // package.json, since a `devDependency` reaching `src` breaks the published package.
      // Purpose: make shipped code import only what a consumer has installed.
      // NG:      import { describe } from 'vite-plus/test'   // a devDependency, missing at the consumer
      // NG:      import fs from 'fs'                         // a Node built-in without `node:`
      // OK:      import { Effect } from 'effect'             // a dependency in package.json
      // OK:      import fs from 'node:fs'
      'custom/no-undeclared-dependency': 'error',
      'import/named': 'error',
      'import/newline-after-import': 'error',
      'import/no-amd': 'error',
      'import/no-dynamic-require': 'error',
      'import/no-webpack-loader-syntax': 'error',
      // A type import and a value import of one module stay two statements
      // (`import/consistent-type-specifier-style`); anything else is one.
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
      // A ratchet, not a target: the widest module today imports 13 others, and a module
      // that needs more is doing the work of two.
      'import/max-dependencies': ['error', { max: 13 }],
      // The process is configured by a config file and flags, never by the environment,
      // and only the CLI entry decides when it ends.
      'node/no-process-env': 'error',
      'unicorn/no-process-exit': 'error',
      // An Effect program reads files through the FileSystem service; a `*Sync` call
      // blocks the event loop under `concurrency: 'unbounded'`.
      'node/no-sync': 'error',
      // A promise is built by `Effect.tryPromise` around an API that returns one, not by hand.
      'promise/avoid-new': 'error',
      'no-promise-executor-return': 'error',

      // Naming. A vague name is banned outright, and a one-letter name is kept to the
      // conventional ones: `k` / `v` for an entry, `s` / `p` / `n` / `m` / `i` for the
      // string, path, name, match and index of a one-line callback, `a` / `b` for a
      // comparator, `z` for zod, and single capitals for type parameters.
      // Purpose: keep one casing for bindings: no snake_case and no stray underscores.
      // NG:      const schema_name = toName(ref)
      // NG:      function load(path_: string) { ... }
      // OK:      const schemaName = toName(ref)
      // OK:      const UserSchema = z.object({})   // PascalCase for a schema or a class
      // OK:      const MAX_DEPTH = 10              // UPPER_SNAKE_CASE for a module constant
      'custom/identifier-case': 'error',
      'id-length': [
        'error',
        {
          min: 2,
          properties: 'never',
          exceptions: [
            '_',
            'k',
            'v',
            's',
            'p',
            'n',
            'm',
            'i',
            'a',
            'b',
            'z',
            'T',
            'K',
            'A',
            'E',
            'M',
          ],
        },
      ],
      'id-denylist': [
        'error',
        'data',
        'tmp',
        'temp',
        'foo',
        'bar',
        'cb',
        'err',
        'e',
        'res',
        'req',
        'obj',
        'val',
        'arr',
        'str',
        'fn',
        'ret',
        'idx',
        'cnt',
        'num',
        'buf',
        'ctx',
        'elem',
        'el',
        'cur',
        'x',
        'y',
      ],
      'func-name-matching': 'error',

      // Size ratchets. The limits are the tightest that hold today, so the deepest
      // nesting in the codebase is as deep as it gets.
      'max-depth': ['error', 4],
      'max-nested-callbacks': ['error', 4],
      'max-classes-per-file': ['error', 2],

      // Conditions. A condition is a boolean, or a string that is always there. Whoever writes
      // it says which "nothing" is meant: a value that may be missing is compared with
      // `undefined` or `null`, whichever its type holds, and a string that may be missing
      // says whether the empty one counts. As nakita628/hakodate-developer-conference-2026.
      // NG:      if (target) { ... }             // target: Target | undefined
      // OK:      if (target !== undefined) { ... }
      // NG:      if (basePath) { ... }           // basePath: string | undefined
      // OK:      if (basePath !== undefined && basePath !== '') { ... }
      // NG:      found.filter((_, index) => removed[index])   // boolean | undefined
      // OK:      found.filter((_, index) => removed[index] === true)
      // A number is never a condition (`allowNumber: false`): `if (minimum)` loses `0`.
      'typescript/strict-boolean-expressions': [
        'error',
        {
          allowNullableBoolean: false,
          allowNullableString: false,
          allowNullableObject: false,
          allowNumber: false,
        },
      ],
      // What the types call impossible is not asked. Where the document may hold what
      // `OpenAPI` does not describe (a key with nothing after it, a `type` that is an
      // object), the value is read as `unknown` or asked through a guard (`isRecord`), which
      // says so; a bare `x !== null` on a type without `null` does not.
      'typescript/no-unnecessary-condition': 'error',

      // Types. The repository writes a dictionary as an index signature
      // (`{ readonly [k: string]: X }`), which can be `readonly` where `Record` cannot say so
      // without a wrapper.
      'typescript/consistent-indexed-object-style': ['error', 'index-signature'],
      'typescript/adjacent-overload-signatures': 'error',
      'typescript/unified-signatures': 'error',
      'typescript/ban-tslint-comment': 'error',
      'typescript/no-unnecessary-qualifier': 'error',
      // No enums, namespaces or parameter properties: none of them survives type stripping,
      // and a union of literals says what an enum says.
      'typescript/no-namespace': 'error',
      'typescript/no-mixed-enums': 'error',
      'typescript/prefer-enum-initializers': 'error',
      'typescript/prefer-literal-enum-member': 'error',
      'oxc/no-const-enum': 'error',
      'typescript/parameter-properties': 'error',
      'typescript/no-empty-interface': 'error',
      // The classes of this package are tagged errors; these keep any other honest.
      'typescript/class-literal-property-style': 'error',
      'typescript/prefer-return-this-type': 'error',
      'typescript/related-getter-setter-pairs': 'error',
      'accessor-pairs': 'error',
      'grouped-accessor-pairs': 'error',
      'class-methods-use-this': 'error',
      'no-constructor-return': 'error',
      'unicorn/no-static-only-class': 'error',
      'unicorn/no-this-assignment': 'error',
      'unicorn/prefer-class-fields': 'error',
      'unicorn/custom-error-definition': 'error',

      // Regex and strings.
      'typescript/prefer-regexp-exec': 'error',
      'unicorn/no-console-spaces': 'error',
      'unicorn/require-number-to-fixed-digits-argument': 'error',

      // Control flow.
      'default-case': 'error',
      'unicorn/switch-case-braces': ['error', 'avoid'],
      'unicorn/switch-case-break-position': 'error',
      'unicorn/prefer-ternary': 'error',
      'unicorn/no-negation-in-equality-check': 'error',
      'logical-assignment-operators': 'error',
      'no-eq-null': 'error',
      'sort-vars': 'error',
      'vars-on-top': 'error',
      'oxc/branches-sharing-code': 'error',
      'oxc/bad-bitwise-operator': 'error',

      // Objects, arrays and built-ins.
      'no-proto': 'error',
      'no-alert': 'error',
      // `unicorn/no-array-method-this-argument` is deliberately absent: it reads the mapper
      // of `Effect.forEach(items, f)` as the `thisArg` of an array method.
      'unicorn/no-instanceof-array': 'error',
      'unicorn/no-new-buffer': 'error',
      'unicorn/no-unnecessary-array-splice-count': 'error',
      'unicorn/no-useless-iterator-to-array': 'error',
      'unicorn/prefer-prototype-methods': 'error',
      'unicorn/prefer-reflect-apply': 'error',
      'unicorn/prefer-date-now': 'error',
      'unicorn/consistent-date-clone': 'error',
      'unicorn/prefer-event-target': 'error',
      'unicorn/prefer-bigint-literals': 'error',
      'unicorn/text-encoding-identifier-case': 'error',
      'unicorn/explicit-timer-delay': 'error',
      'unicorn/consistent-assert': 'error',
      'unicorn/prefer-top-level-await': 'error',
      'unicorn/require-module-attributes': 'error',

      // JSDoc: a tag that is written says something.
      'jsdoc/check-access': 'error',
      'jsdoc/no-blank-blocks': 'error',
      'jsdoc/require-param-name': 'error',
      'jsdoc/require-param-description': 'error',
      'jsdoc/require-returns-description': 'error',
      'jsdoc/check-property-names': 'error',
      'jsdoc/implements-on-classes': 'error',
      'jsdoc/no-defaults': 'error',
      'jsdoc/require-property': 'error',
      'jsdoc/require-property-description': 'error',
      'jsdoc/require-property-name': 'error',
      'jsdoc/require-throws-description': 'error',
      'jsdoc/require-yields-description': 'error',

      // A module is named in kebab case (`handler-files.ts`), as the files it generates are.
      'unicorn/filename-case': 'error',
    },
    // Layering of src: each directory may import only the siblings its message lists.
    // Regexes match relative specifiers only, so packages never collide with a directory name.
    overrides: [
      {
        // Purpose: `context` declares what a run shares: a service is a name and a type, so the
        //          layer reads nothing of the project. It is read where a file is written
        //          (`emit`, `core`) and provided where a run starts (`core`); `format`, `file`,
        //          `helper` and `generator` take what they need as arguments.
        // NG:      import { fmt } from '../format/index.js'
        // OK:      import { Context } from 'effect'
        files: ['src/context/**'],
        rules: {
          'custom/no-effect-context': 'off',
          'no-restricted-imports': [
            'error',
            { patterns: [{ group: ['../**'], message: 'context imports nothing of the project' }] },
          ],
        },
      },
      {
        files: ['src/format/**', 'src/file/**', 'src/config/**', 'src/openapi/**', 'src/utils/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                { regex: '^\\.\\./', message: 'leaf module: no project-internal imports allowed' },
              ],
            },
          ],
        },
      },
      {
        // Purpose: `emit` formats and writes what it is handed, as the `WriteOptions` of the
        //          run ask; it reads nothing of what generates the code.
        // NG:      import { makeImports } from '../helper/imports.js'
        // OK:      import { fmt } from '../format/index.js'
        files: ['src/emit/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex:
                    '^(\\.\\./)+(cli|config|core|generator|helper|merge|openapi|vite-plugin)(/.*)?$',
                  message: 'emit may only import context, format, file, utils',
                },
              ],
            },
          ],
        },
      },
      {
        // Purpose: `merge` reads syntax; the rest of `helper` is above `merge`, so of it only
        //          the one module that imports nothing of the project may be read.
        // NG:      import { makeImports } from '../helper/imports.js'
        // OK:      import { parseSource } from '../helper/syntax.js'
        // A glob list, not a regex: the regex engine behind this rule has no lookahead.
        files: ['src/merge/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: [
                    '../**',
                    '!../utils/**',
                    '!../helper',
                    '../helper/**',
                    '!../helper/syntax.js',
                  ],
                  message: 'merge may only import utils, helper/syntax',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/helper/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex:
                    '^(\\.\\./)+(cli|config|context|core|emit|file|format|generator|merge|openapi|vite-plugin)(/.*)?$',
                  message: 'helper may only import helper, utils',
                },
              ],
            },
          ],
        },
      },
      {
        // Purpose: `merge` reads `helper/syntax` from below the rest of `helper`, so it reads
        //          nothing of the project.
        // NG:      import { collectFreeIdentifiers } from './identifiers.js'
        // OK:      import { parseSync } from 'oxc-parser'
        files: ['src/helper/syntax.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  group: ['../**', './**'],
                  message: 'helper/syntax imports nothing of the project',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/generator/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex:
                    '^(\\.\\./)+(cli|config|context|core|emit|file|format|merge|openapi|vite-plugin)(/.*)?$',
                  message: 'generator may only import helper, utils',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/core/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex: '^(\\.\\./)+(cli|config|vite-plugin)(/.*)?$',
                  message:
                    'core may only import context, helper, generator, emit, file, format, merge, openapi, utils',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/cli/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex:
                    '^(\\.\\./)+(context|emit|file|format|generator|helper|merge|openapi)(/.*)?$',
                  message: 'cli may only import config, core, utils',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/vite-plugin/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex:
                    '^(\\.\\./)+(cli|context|emit|file|format|generator|helper|merge|openapi)(/.*)?$',
                  message: 'vite-plugin may only import config, core, utils',
                },
              ],
            },
          ],
        },
      },
      {
        // Purpose: only what meets a world that is not an Effect runs one: the hooks Vite
        //          calls. `no-effect-run` itself skips test files, which run the Effect they
        //          assert on.
        // NG:      const text = await Effect.runPromise(readFile(path))   // in src/core
        // OK:      await Effect.runPromise(regenerate())                  // a Vite hook
        files: ['src/vite-plugin/**'],
        rules: { 'custom/no-effect-run': 'off' },
      },
      {
        // The lint plugin is plain JavaScript over the AST oxlint hands it, which has no types
        // here: the rules that police `any` have nothing to read.
        files: ['lint/**'],
        rules: {
          // A rule asks a path that may be missing with a pattern, which no path matches as ''.
          'custom/no-empty-string-fallback': 'off',
          'typescript/no-unsafe-argument': 'off',
          'typescript/no-unsafe-assignment': 'off',
          'typescript/no-unsafe-member-access': 'off',
          'typescript/no-unsafe-call': 'off',
          'typescript/no-unsafe-return': 'off',
          'typescript/strict-boolean-expressions': 'off',
          'typescript/no-unnecessary-condition': 'off',
        },
      },
      {
        // wakuseiVite(): any is intentional — avoids forcing Vite/Rollup type installs on
        // consumers.
        files: ['src/vite-plugin/index.ts'],
        rules: { 'typescript/no-explicit-any': 'off' },
      },
      {
        // Test files may cast and use `any`; the type-safety rules that exist only to police
        // those casts are scoped off here, nothing else is.
        files: ['**/*.test.ts'],
        plugins: ['vitest'],
        rules: {
          // A test arranges and asserts imperatively when that is the clearest way to
          // spell a fixture out; the structural rules describe `src`, not the suite.
          'custom/effect-gen-return': 'off',
          'custom/function-declaration': 'off',
          'custom/no-single-use-wrapper': 'off',
          'custom/predicate-is-name': 'off',
          // `let` declared per suite and assigned in a hook is the shape of a fixture,
          // not an uninitialized binding waiting to bite.
          'init-declarations': 'off',
          // Stub callbacks (`() => {}` passed to a plugin hook or a spy) are the point.
          'no-empty-function': 'off',
          // Mock implementations return whatever is convenient; the contract they stand
          // in for is what the assertions check.
          'typescript/strict-void-return': 'off',
          // Assertions frequently nest a narrowing `if` inside a guard, which reads as a
          // lonely `if` while spelling out the case under test.
          'unicorn/no-lonely-if': 'off',
          'no-restricted-imports': 'off',
          'typescript/no-explicit-any': 'off',
          'typescript/consistent-type-assertions': 'off',
          'typescript/no-unsafe-type-assertion': 'off',
          // `strict-boolean-expressions` and `no-unnecessary-condition` stay on, as set for `src`
          // above.
          // Purpose: catch a condition that is always true, which hides the assertion behind it.
          // NG:      if (result) expect(result.data).toBe('x')   // a safeParse result is an object
          // OK:      if (result.success) expect(result.data).toBe('x')
          'typescript/no-unsafe-argument': 'off',
          'typescript/no-unsafe-assignment': 'off',
          'typescript/no-unsafe-member-access': 'off',
          'typescript/no-unsafe-call': 'off',
          'typescript/no-unsafe-return': 'off',
          // The other vitest rules this suite relies on (no-focused-tests, expect-expect, ...)
          // sit in the correctness / suspicious categories, so enabling the plugin is enough.
          // The suite asserts inside conditionals where a result is narrowed first.
          'vitest/no-conditional-expect': 'off',
          'jest/no-conditional-expect': 'off',
          // The jest plugin does not know vitest's `describe(name, options, fn)`, and reports
          // the options object as a callback that is not a function. `vitest/valid-describe-callback`
          // reads the signature as it is.
          'jest/valid-describe-callback': 'off',
          // Fixtures feed and assert on source text that contains a literal `${...}`;
          // there that is the value under test, not a lost backtick.
          'no-template-curly-in-string': 'off',
          // The suite drives real files and subprocesses: it reads and writes
          // synchronously, waits on hand-built promises and nests `describe` callbacks.
          'node/no-sync': 'off',
          'promise/avoid-new': 'off',
          'no-promise-executor-return': 'off',
          'max-nested-callbacks': 'off',
          // A fixture names its throwaway values as briefly as it likes.
          'id-length': 'off',
          'id-denylist': 'off',
          'custom/identifier-case': 'off',
          'custom/no-undeclared-dependency': 'off',
          'vitest/consistent-each-for': 'error',
          'vitest/consistent-vitest-vi': 'error',
          'vitest/consistent-test-filename': 'error',
          'vitest/max-nested-describe': 'error',
          'vitest/no-import-node-test': 'error',
          'vitest/no-unneeded-async-expect-function': 'error',
          'vitest/prefer-called-exactly-once-with': 'error',
          'vitest/prefer-called-once': 'error',
          'vitest/prefer-mock-promise-shorthand': 'error',
          'vitest/prefer-mock-return-shorthand': 'error',
          'vitest/prefer-strict-boolean-matchers': 'error',
          'vitest/prefer-strict-equal': 'error',
          'vitest/prefer-to-be': 'error',
          'vitest/prefer-to-be-object': 'error',
          'vitest/prefer-to-contain': 'error',
          'vitest/prefer-to-have-length': 'error',
          'vitest/prefer-comparison-matcher': 'error',
          'vitest/prefer-expect-resolves': 'error',
          'vitest/prefer-todo': 'error',
          'vitest/prefer-importing-vitest-globals': 'error',
          'vitest/no-identical-title': 'error',
          'vitest/valid-expect': 'error',
          'vitest/valid-title': 'error',
          'vitest/valid-describe-callback': 'error',
          // An `expect` outside a test case is never run and never reported.
          'vitest/no-standalone-expect': 'error',
          'vitest/no-test-return-statement': 'error',
          'vitest/no-test-prefixes': 'error',
          'vitest/no-duplicate-hooks': 'error',
          'vitest/prefer-hooks-on-top': 'error',
          'vitest/prefer-hooks-in-order': 'error',
          'vitest/consistent-test-it': 'error',
          'vitest/no-alias-methods': 'error',
          'vitest/prefer-equality-matcher': 'error',
          // `vitest/prefer-called-with` is deliberately absent: the vite-plugin suite
          // asserts that a hook fired at all, and pinning arguments there would test the
          // plugin's internal call shape rather than its contract.
          'vitest/require-to-throw-message': 'error',
          'vitest/prefer-each': 'error',
          'vitest/prefer-spy-on': 'error',
          'vitest/no-mocks-import': 'error',
          // Snapshots are a partial-match assertion by another name, so they are kept
          // small and literal where they appear at all.
          'vitest/no-interpolation-in-snapshots': 'error',
          'vitest/no-large-snapshots': 'error',
        },
      },
    ],
  },
  // Style (printWidth / quotes / semicolons / import sorting) is inherited from the root
  // vite.config.ts; only the paths this workspace skips are declared here.
  fmt: {
    ignorePatterns: ['**/node_modules/**', '**/dist/**', 'out/**', 'tmp/**', 'tmp-*/**'],
  },
})

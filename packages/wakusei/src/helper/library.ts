import { makeSafeKey } from 'oas-truth'

import type { ImportEntry } from './imports.js'

/** The validator libraries wakusei generates for; each one implements Standard Schema, which oRPC takes. */
export type SchemaLib = 'zod' | 'valibot' | 'arktype'

/**
 * What wakusei needs per validator library beyond oas-truth's adapter: the object a
 * procedure's combined input is built from, and the identifiers generated code may import.
 */
type Library = {
  /** An object schema over `key:value` fields. */
  readonly object: (fields: readonly string[]) => string
  /** One object field; an optional one may be absent from the input. */
  readonly field: (key: string, expr: string, required: boolean) => string
  /** A value that matches `expr` or is absent, as an optional request body is. */
  readonly optional: (expr: string) => string
  /** An object field that may be absent or `undefined`, as oRPC hands over a body not sent. */
  readonly optionalField: (key: string, expr: string) => string
  /** A value that matches one of `members`; one member is that member itself. */
  readonly union: (members: readonly string[]) => string
  readonly imports: readonly ImportEntry[]
}

const LIBRARIES: { readonly [K in SchemaLib]: Library } = {
  zod: {
    object: (fields) => `z.object({${fields.join(',')}})`,
    field: (key, expr, required) =>
      `${makeSafeKey(key)}:${required ? expr : `${expr}.exactOptional()`}`,
    optional: (expr) => `${expr}.optional()`,
    optionalField: (key, expr) => `${makeSafeKey(key)}:${expr}.optional()`,
    union: (members) =>
      members.length === 1 ? members.join('') : `z.union([${members.join(',')}])`,
    imports: [{ name: 'z', from: 'zod', style: 'namespace' }],
  },
  valibot: {
    object: (fields) => `v.object({${fields.join(',')}})`,
    field: (key, expr, required) =>
      `${makeSafeKey(key)}:${required ? expr : `v.optional(${expr})`}`,
    optional: (expr) => `v.optional(${expr})`,
    optionalField: (key, expr) => `${makeSafeKey(key)}:v.optional(${expr})`,
    union: (members) =>
      members.length === 1 ? members.join('') : `v.union([${members.join(',')}])`,
    imports: [{ name: 'v', from: 'valibot', style: 'namespace' }],
  },
  arktype: {
    object: (fields) => `type({${fields.join(',')}})`,
    // arktype marks an optional key in the key itself; the value stays the plain type.
    field: (key, expr, required) =>
      `${required ? makeSafeKey(key) : JSON.stringify(`${key}?`)}:${expr}`,
    optional: (expr) => `${expr}.or("undefined")`,
    optionalField: (key, expr) => `${JSON.stringify(`${key}?`)}:${expr}.or("undefined")`,
    union: ([first = '', ...rest]) => `${first}${rest.map((member) => `.or(${member})`).join('')}`,
    // `scope` is what oas-truth builds an arktype `$ref` cycle with.
    imports: [
      { name: 'type', from: 'arktype' },
      { name: 'scope', from: 'arktype' },
    ],
  },
}

export function getLibrary(lib: SchemaLib) {
  return LIBRARIES[lib]
}

/** The oRPC entry points and the library namespace; `withImports` keeps only the referenced ones. */
export function makeLibraryImports(lib: SchemaLib): readonly ImportEntry[] {
  return [
    { name: 'os', from: '@orpc/server' },
    { name: 'implement', from: '@orpc/server' },
    { name: 'oc', from: '@orpc/contract' },
    // The route of a procedure is `.meta(openapi({...}))`.
    { name: 'openapi', from: '@orpc/openapi' },
    ...LIBRARIES[lib].imports,
  ]
}

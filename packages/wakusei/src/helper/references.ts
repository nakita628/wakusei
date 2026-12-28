import { isDeepStrictEqual } from 'node:util'

import type { Schema } from 'oas-truth'
import { isRecord } from 'oas-truth'

import { getByPointer } from './operations.js'

type Schemas = { readonly [k: string]: Schema }

/**
 * The keywords that describe a schema and check nothing (JSON Schema's annotations, OpenAPI's
 * `example`, `externalDocs` and `xml`).
 */
const ANNOTATIONS = new Set([
  '$comment',
  'title',
  'description',
  'default',
  'deprecated',
  'readOnly',
  'writeOnly',
  'examples',
  'example',
  'externalDocs',
  'xml',
])

/** Whether the keyword `key` checks nothing: an annotation, or an extension (`x-internal`). */
export function isAnnotation(key: string) {
  return ANNOTATIONS.has(key) || key.startsWith('x-')
}

/** Whether `schema` is a `$ref` with nothing beside it that checks a value: its component. */
export function isBareReference(schema: Schema) {
  return (
    schema.$ref !== undefined &&
    Object.keys(schema).every((key) => key === '$ref' || isAnnotation(key))
  )
}

/** The keywords whose value is a schema, or a list of them. */
export const SCHEMA_KEYWORDS = new Set([
  'items',
  'prefixItems',
  'unevaluatedItems',
  'contains',
  'additionalProperties',
  'unevaluatedProperties',
  'propertyNames',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
])

/** The keywords whose value has a schema under each name. */
export const NAMED_SCHEMA_KEYWORDS = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
])

/** The keywords of a least value: of two, the higher holds for both. */
const LOWER_BOUNDS = new Set([
  'minimum',
  'exclusiveMinimum',
  'minLength',
  'minItems',
  'minProperties',
])

/** The keywords of a greatest value: of two, the lower holds for both. */
const UPPER_BOUNDS = new Set([
  'maximum',
  'exclusiveMaximum',
  'maxLength',
  'maxItems',
  'maxProperties',
])

/** Whether `value` is a schema with keywords, not the boolean OpenAPI 3.1 allows in its place. */
function isSchema(value: unknown): value is Schema {
  return isRecord(value)
}

/** `record` with `map` over each of its values. */
function mapValues<T extends object>(record: T, map: (value: unknown, key: string) => unknown): T {
  const mapped = Object.entries(record).map(
    ([key, value]: readonly [string, unknown]): readonly [string, unknown] => [
      key,
      map(value, key),
    ],
  )
  return { ...record, ...Object.fromEntries(mapped) }
}

/**
 * `schema` with `read` over each schema a keyword of it holds. The members of a `discriminator`
 * stay the references its mapping names them by.
 */
function mapSubschemas(schema: Schema, read: (subschema: Schema) => Schema) {
  const each = (value: unknown) => (isSchema(value) ? read(value) : value)
  return mapValues(schema, (value, key) => {
    if (schema.discriminator !== undefined && (key === 'oneOf' || key === 'anyOf')) return value
    if (NAMED_SCHEMA_KEYWORDS.has(key) && isRecord(value)) return mapValues(value, each)
    if (!SCHEMA_KEYWORDS.has(key)) return value
    return Array.isArray(value) ? value.map(each) : each(value)
  })
}

/** The `$ref`s written in `value`, at any depth. */
function referencesIn(value: unknown): readonly string[] {
  if (typeof value !== 'object' || value === null) return []
  const own = isRecord(value) && typeof value.$ref === 'string' ? [value.$ref] : []
  return [...own, ...Object.values(value).flatMap(referencesIn)]
}

/** Whether a `$ref` in `schema` leads, through the ones in what it points to, to one of `refs`. */
function isLeadingTo(refs: readonly string[], schema: Schema, schemas: Schemas) {
  if (refs.length === 0) return false
  const met = new Set(referencesIn(schema))
  // A Set also goes through what is added to it on the way.
  for (const ref of met) {
    for (const next of referencesIn(getByPointer({ components: { schemas } }, ref))) met.add(next)
  }
  return refs.some((ref) => met.has(ref))
}

/**
 * Whether `schema` has a keyword about another of its own, which `other` has as well: it would
 * be about both when joined. `additionalProperties` is about the keys that `properties` does not
 * declare, and the boolean `exclusiveMinimum` of OpenAPI 3.0 about the `minimum`.
 */
function hasKeywordAbout(schema: Schema, other: Schema) {
  return (
    (schema.additionalProperties !== undefined &&
      schema.additionalProperties !== true &&
      (other.properties !== undefined || other.patternProperties !== undefined)) ||
    (schema.exclusiveMinimum === true && other.minimum !== undefined) ||
    (schema.exclusiveMaximum === true && other.maximum !== undefined)
  )
}

/**
 * `a` and `b` in one record, with `join` over the two values of a key that both have.
 * `undefined` when `join` has no value for one.
 */
function joinRecords<T extends object>(
  a: T,
  b: T,
  join: (key: string, a: unknown, b: unknown) => unknown,
): T | undefined {
  const own = new Map<string, unknown>(Object.entries(a))
  const joined = Object.entries(b).map(
    ([key, value]: readonly [string, unknown]): readonly [string, unknown] => [
      key,
      own.has(key) ? join(key, own.get(key), value) : value,
    ],
  )
  return joined.some(([, value]) => value === undefined)
    ? undefined
    : { ...a, ...Object.fromEntries(joined) }
}

/**
 * One schema that checks what `a` and `b` both do, by the keywords of the two. `undefined` when
 * it takes more than one, as for a keyword each has with a value of its own (an `enum`).
 */
function joinSchemas(a: Schema, b: Schema): Schema | undefined {
  if (hasKeywordAbout(a, b) || hasKeywordAbout(b, a)) return undefined
  return joinRecords(a, b, (key, own, value) => {
    if (isAnnotation(key) || isDeepStrictEqual(own, value)) return value
    if (key === 'required') return [...new Set([...(a.required ?? []), ...(b.required ?? [])])]
    if (key === 'properties') {
      return joinRecords(a.properties ?? {}, b.properties ?? {}, (_, first, second) =>
        isSchema(first) && isSchema(second) ? joinSchemas(first, second) : undefined,
      )
    }
    if (typeof own !== 'number' || typeof value !== 'number') return undefined
    if (LOWER_BOUNDS.has(key)) return Math.max(own, value)
    return UPPER_BOUNDS.has(key) ? Math.min(own, value) : undefined
  })
}

/**
 * What `schema` checks, in one schema without a `$ref` or an `allOf`: the schema its `$ref`
 * points to and the members of its `allOf`, joined with the keywords beside them. `undefined`
 * when it takes more than one, or when a `$ref` points to nothing or back to itself.
 */
function joinReferences(
  schema: Schema,
  schemas: Schemas,
  isKept: (schema: Schema) => boolean,
  following: readonly string[],
): Schema | undefined {
  const { $ref: ref, allOf = [], ...own } = schema
  const target =
    ref === undefined || following.includes(ref)
      ? undefined
      : getByPointer({ components: { schemas } }, ref)
  if (ref !== undefined && !isSchema(target)) return undefined
  const parts = [
    ...(ref !== undefined && isSchema(target)
      ? [joinReferences(target, schemas, isKept, [...following, ref])]
      : []),
    ...allOf.map((member) =>
      isSchema(member) ? joinReferences(member, schemas, isKept, following) : undefined,
    ),
    mapSubschemas(own, (subschema) => inlineReferences(subschema, schemas, isKept, following)),
  ]
  return parts.reduce((joined, part) =>
    joined === undefined || part === undefined ? undefined : joinSchemas(joined, part),
  )
}

/**
 * `schema` with each `$ref` into `schemas` replaced by the schema it points to, as if the
 * document had it there: `{ $ref: Count, maximum: 5 }` is `{ type: integer, minimum: 1,
 * maximum: 5 }`. That is one schema, with the members of an `allOf` in it too, since a text is
 * read once: two schemas that each read it do not agree on its value.
 *
 * A `$ref` stays where `isKept` takes the schema it stands for as the component declares it,
 * where that schema cannot be written as one (see {@link joinReferences}), and where it leads
 * back to a component it is in: components that refer to each other, each written out in the
 * others, would grow with the number of ways through them. `following` holds the `$ref`s
 * followed to `schema`.
 */
export function inlineReferences(
  schema: Schema,
  schemas: Schemas,
  isKept: (schema: Schema) => boolean,
  following: readonly string[] = [],
): Schema {
  if (referencesIn(schema).length === 0) return schema
  if (schema.$ref === undefined && schema.allOf === undefined) {
    return mapSubschemas(schema, (subschema) =>
      inlineReferences(subschema, schemas, isKept, following),
    )
  }
  const joined = isLeadingTo(following, schema, schemas)
    ? undefined
    : joinReferences(schema, schemas, isKept, following)
  return joined === undefined || isKept(joined) ? schema : joined
}

import type { OpenAPI } from 'oas-truth'
import { isRecord, toIdentifierPascalCase } from 'oas-truth'

import { getByPointer, parsePointer } from './operations.js'
import { NAMED_SCHEMA_KEYWORDS, SCHEMA_KEYWORDS } from './references.js'

/** The keywords of a schema whose value has a schema under each name, `$defs` among them. */
const SCHEMA_MAPS = new Set([...NAMED_SCHEMA_KEYWORDS, '$defs', 'definitions'])

/** The keys of the document whose value is data, which no schema is read from. */
const DATA_KEYS = new Set(['example', 'examples'])

/** Whether `tokens` start with `prefix`. */
function isUnder(tokens: readonly string[], prefix: readonly string[]) {
  return prefix.length <= tokens.length && prefix.every((token, i) => tokens[i] === token)
}

/** `tokens` as the fragment of a `$ref`: `~` as `~0` and `/` as `~1`, each percent-encoded. */
function toPointer(tokens: readonly string[]) {
  return `#${tokens
    .map((token) => `/${encodeURIComponent(token.replaceAll('~', '~0').replaceAll('/', '~1'))}`)
    .join('')}`
}

/**
 * `schema` with `rewrite` over each `$ref` in it, at any depth: of its subschemas, of the members
 * of a `discriminator` and of the `$ref`s its `mapping` names them by.
 */
function mapSchemaReferences(schema: unknown, rewrite: (ref: string) => string): unknown {
  if (Array.isArray(schema)) return schema.map((item) => mapSchemaReferences(item, rewrite))
  if (!isRecord(schema)) return schema
  const each = (value: unknown) => mapSchemaReferences(value, rewrite)
  const entries = Object.entries(schema).map(([key, value]): readonly [string, unknown] => {
    if (key === '$ref' && typeof value === 'string') return [key, rewrite(value)]
    if (SCHEMA_KEYWORDS.has(key)) return [key, each(value)]
    if (SCHEMA_MAPS.has(key) && isRecord(value)) {
      return [key, Object.fromEntries(Object.entries(value).map(([name, v]) => [name, each(v)]))]
    }
    if (key === 'discriminator' && isRecord(value) && isRecord(value.mapping)) {
      const mapping = Object.entries(value.mapping).map(
        ([name, ref]): readonly [string, unknown] => [
          name,
          typeof ref === 'string' ? rewrite(ref) : ref,
        ],
      )
      return [key, { ...value, mapping: Object.fromEntries(mapping) }]
    }
    return [key, value]
  })
  return Object.fromEntries(entries)
}

/**
 * `value`, a part of the document, with `rewrite` over each `$ref` of a schema in it: of the
 * `schema` of a parameter, a header or a media type, and of each entry of `components.schemas`.
 * `tokens` say where `value` is.
 */
function mapDocumentReferences(
  value: unknown,
  rewrite: (ref: string) => string,
  tokens: readonly string[] = [],
): unknown {
  const key = tokens.at(-1)
  if (key === 'schema' || (tokens.length === 3 && isUnder(tokens, ['components', 'schemas']))) {
    return mapSchemaReferences(value, rewrite)
  }
  if (Array.isArray(value)) {
    return value.map((item, i) => mapDocumentReferences(item, rewrite, [...tokens, String(i)]))
  }
  if (!isRecord(value)) return value
  const entries = Object.entries(value).map(([name, child]): readonly [string, unknown] =>
    DATA_KEYS.has(name) || name.startsWith('x-')
      ? [name, child]
      : [name, mapDocumentReferences(child, rewrite, [...tokens, name])],
  )
  return Object.fromEntries(entries)
}

/** `value` with `replacement` at `tokens`, each object on the way copied. */
function setAt(value: unknown, tokens: readonly string[], replacement: unknown): unknown {
  const [token, ...rest] = tokens
  if (token === undefined) return replacement
  if (Array.isArray(value)) {
    return value.map((item: unknown, i) =>
      String(i) === token ? setAt(item, rest, replacement) : item,
    )
  }
  const record = isRecord(value) ? value : {}
  return { ...record, [token]: setAt(record[token], rest, replacement) }
}

/** `name`, or the first of `name2`, `name3`, … that `taken` does not have. */
function claimKey(name: string, taken: ReadonlySet<string>, n = 2): string {
  if (!taken.has(name)) return name
  return taken.has(`${name}${n}`) ? claimKey(name, taken, n + 1) : `${name}${n}`
}

/**
 * The schemas a `$ref` of a schema points to outside `components.schemas` (the schema of a
 * request body that bundling keeps for the file two places use, a parameter's schema): each
 * with the tokens of where it is, in the order the document first refers to them. One inside
 * another is the part of it it is.
 */
function makeForeignTargets(openapi: OpenAPI) {
  const refs = new Set<string>()
  mapDocumentReferences(openapi, (ref) => {
    refs.add(ref)
    return ref
  })
  const targets = [...refs].flatMap((ref) => {
    const tokens = parsePointer(ref)
    return tokens === undefined ||
      tokens.length === 0 ||
      isUnder(tokens, ['components', 'schemas']) ||
      !isRecord(getByPointer(openapi, ref))
      ? []
      : [tokens]
  })
  const unique = targets.filter(
    (tokens, i) => targets.findIndex((other) => isUnder(other, tokens)) === i,
  )
  return unique.filter(
    (tokens) => !unique.some((other) => other !== tokens && isUnder(tokens, other)),
  )
}

/**
 * `openapi` with each schema a `$ref` of a schema points to outside `components.schemas` moved
 * there, and every `$ref` to it, or into it, pointing there: only the entries of
 * `components.schemas` are declared, so such a `$ref` would name a constant nothing declares.
 * Where the schema was, a `$ref` to its entry stands. The entry is named after where the schema
 * was (`#/paths/~1pets/post/requestBody/content/application~1json/schema` is
 * `PathsPetsPostRequestBodyContentApplicationJson`), with a number after a name already taken,
 * and comes after the entries the document has, whose names stay as they are.
 */
export function hoistSchemas(openapi: OpenAPI): OpenAPI {
  const taken = new Set(Object.keys(openapi.components?.schemas ?? {}))
  const moves = makeForeignTargets(openapi).map((tokens) => {
    const named = tokens.at(-1) === 'schema' ? tokens.slice(0, -1) : tokens
    const key = claimKey(toIdentifierPascalCase(named.join(' ')) || 'Schema', taken)
    taken.add(key)
    return { tokens, key, schema: getByPointer(openapi, toPointer(tokens)) }
  })
  if (moves.length === 0) return openapi
  const rewrite = (ref: string) => {
    const tokens = parsePointer(ref)
    const move = moves.find((entry) => tokens !== undefined && isUnder(tokens, entry.tokens))
    return tokens === undefined || move === undefined
      ? ref
      : toPointer(['components', 'schemas', move.key, ...tokens.slice(move.tokens.length)])
  }
  const placed = moves.reduce<unknown>(
    (document, { tokens, key }) =>
      setAt(document, tokens, { $ref: toPointer(['components', 'schemas', key]) }),
    openapi,
  )
  const withEntries = setAt(placed, ['components', 'schemas'], {
    ...openapi.components?.schemas,
    ...Object.fromEntries(moves.map(({ key, schema }) => [key, schema])),
  })
  const rewritten = mapDocumentReferences(withEntries, rewrite)
  return isRecord(rewritten) ? { ...openapi, ...rewritten } : openapi
}

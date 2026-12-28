import type { OpenAPI } from 'oas-truth'
import { isRecord, toIdentifierPascalCase } from 'oas-truth'

import { getByPointer, parsePointer } from './operations.js'
import { isBareReference, NAMED_SCHEMA_KEYWORDS, SCHEMA_KEYWORDS } from './references.js'

/** The keywords whose value is a schema, or a list of them, older drafts' among them. */
const SUBSCHEMA_KEYWORDS = new Set([...SCHEMA_KEYWORDS, 'contentSchema', 'additionalItems'])

/**
 * The keywords of a schema whose value has a schema under each name, `$defs` and `dependencies`
 * among them (a list of names in `dependencies` has no `$ref` to read).
 */
const SCHEMA_MAPS = new Set([...NAMED_SCHEMA_KEYWORDS, '$defs', 'definitions', 'dependencies'])

/** The methods of a Path Item, whose values are Operations. */
const METHODS = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
  'query',
])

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
 * of a `discriminator` and of the `$ref`s its `mapping` names them by. Each schema on the way is
 * added to `schemas`, when given.
 */
function mapSchemaReferences(
  schema: unknown,
  rewrite: (ref: string) => string,
  schemas?: Set<unknown>,
): unknown {
  if (Array.isArray(schema)) {
    return schema.map((item: unknown) => mapSchemaReferences(item, rewrite, schemas))
  }
  if (!isRecord(schema)) return schema
  schemas?.add(schema)
  const each = (value: unknown) => mapSchemaReferences(value, rewrite, schemas)
  const entries = Object.entries(schema).map(([key, value]): readonly [string, unknown] => {
    if (key === '$ref' && typeof value === 'string') return [key, rewrite(value)]
    if (SUBSCHEMA_KEYWORDS.has(key)) return [key, each(value)]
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

/** `value`, when an object, with `read` over the value of each key. */
function mapRecord(value: unknown, read: (child: unknown, key: string) => unknown): unknown {
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, child]): readonly [string, unknown] => [
      key,
      read(child, key),
    ]),
  )
}

/**
 * `value`, a map of named objects, with `read` over each: a key that starts with `x-` is an
 * extension where `skipsExtensions` says the map can have one (`paths`, `responses`).
 */
function mapNamed(value: unknown, read: (child: unknown) => unknown, skipsExtensions = false) {
  return mapRecord(value, (child, key) =>
    skipsExtensions && key.startsWith('x-') ? child : read(child),
  )
}

/** `value`, a list of parameters, with `read` over each schema in them. */
function mapParameters(value: unknown, read: (schema: unknown) => unknown) {
  return Array.isArray(value)
    ? value.map((parameter: unknown) => mapParameterSchemas(parameter, read))
    : value
}

/** `value`, a Media Type Object, with `read` over each schema in it, of its encodings' headers too. */
function mapMediaTypeSchemas(value: unknown, read: (schema: unknown) => unknown): unknown {
  return mapRecord(value, (child, key) => {
    if (key === 'schema' || key === 'itemSchema') return read(child)
    if (key !== 'encoding') return child
    return mapNamed(child, (encoding) =>
      mapRecord(encoding, (field, name) =>
        name === 'headers' ? mapNamed(field, (header) => mapParameterSchemas(header, read)) : field,
      ),
    )
  })
}

/** `value`, the `content` of an object, with `read` over each schema of its media types. */
function mapContentSchemas(value: unknown, read: (schema: unknown) => unknown) {
  return mapNamed(value, (mediaType) => mapMediaTypeSchemas(mediaType, read))
}

/** `value`, a Parameter or Header Object, with `read` over its schema and its `content`'s. */
function mapParameterSchemas(value: unknown, read: (schema: unknown) => unknown): unknown {
  return mapRecord(value, (child, key) => {
    if (key === 'schema') return read(child)
    return key === 'content' ? mapContentSchemas(child, read) : child
  })
}

/** `value`, a Request Body or Response Object, with `read` over each schema in it. */
function mapBodySchemas(value: unknown, read: (schema: unknown) => unknown): unknown {
  return mapRecord(value, (child, key) => {
    if (key === 'content') return mapContentSchemas(child, read)
    return key === 'headers'
      ? mapNamed(child, (header) => mapParameterSchemas(header, read))
      : child
  })
}

/** `value`, a map of Callback Objects, with `read` over each schema in their Path Items. */
function mapCallbacks(value: unknown, read: (schema: unknown) => unknown) {
  return mapNamed(value, (callback) =>
    mapNamed(callback, (pathItem) => mapPathItemSchemas(pathItem, read), true),
  )
}

/** `value`, an Operation, with `read` over each schema in it. */
function mapOperationSchemas(value: unknown, read: (schema: unknown) => unknown): unknown {
  return mapRecord(value, (child, key) => {
    if (key === 'parameters') return mapParameters(child, read)
    if (key === 'requestBody') return mapBodySchemas(child, read)
    if (key === 'responses') {
      return mapNamed(child, (response) => mapBodySchemas(response, read), true)
    }
    return key === 'callbacks' ? mapCallbacks(child, read) : child
  })
}

/** `value`, a Path Item, with `read` over each schema in it. */
function mapPathItemSchemas(value: unknown, read: (schema: unknown) => unknown): unknown {
  return mapRecord(value, (child, key) => {
    if (key === 'parameters') return mapParameters(child, read)
    if (METHODS.has(key)) return mapOperationSchemas(child, read)
    return key === 'additionalOperations'
      ? mapNamed(child, (operation) => mapOperationSchemas(operation, read))
      : child
  })
}

/** The reader of each kind of `components`, by its key. */
const COMPONENT_READERS: {
  readonly [k: string]: (value: unknown, read: (schema: unknown) => unknown) => unknown
} = {
  schemas: (value, read) => read(value),
  parameters: mapParameterSchemas,
  headers: mapParameterSchemas,
  requestBodies: mapBodySchemas,
  responses: mapBodySchemas,
  mediaTypes: mapMediaTypeSchemas,
  pathItems: mapPathItemSchemas,
  callbacks: (value, read) =>
    mapNamed(value, (pathItem) => mapPathItemSchemas(pathItem, read), true),
}

/**
 * `document` with `rewrite` over each `$ref` of a schema in it: of the schemas of parameters,
 * headers and media types, where the document has them by its structure, and of each entry of
 * `components.schemas`. Examples and extensions are left as they are. Each schema on the way is
 * added to `schemas`, when given.
 */
function mapDocumentReferences(
  document: unknown,
  rewrite: (ref: string) => string,
  schemas?: Set<unknown>,
) {
  const read = (schema: unknown) => mapSchemaReferences(schema, rewrite, schemas)
  return mapRecord(document, (child, key) => {
    if (key === 'paths') return mapNamed(child, (item) => mapPathItemSchemas(item, read), true)
    if (key === 'webhooks') return mapNamed(child, (item) => mapPathItemSchemas(item, read))
    if (key !== 'components') return child
    return mapRecord(child, (components, kind) => {
      const reader = Object.hasOwn(COMPONENT_READERS, kind) ? COMPONENT_READERS[kind] : undefined
      return reader === undefined
        ? components
        : mapNamed(components, (entry) => reader(entry, read))
    })
  })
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

/** The top-level keys whose entries some documents keep schemas in, outside OpenAPI's fields. */
const DEFINITIONS = ['definitions', '$defs']

/**
 * The schemas a `$ref` of a schema points to outside `components.schemas` (the schema of a
 * request body that bundling keeps for the file two places use, a parameter's schema), as the
 * tokens of where each is, in the order the document first refers to them, and the `$ref`s that
 * point to a bare `$ref` (see {@link isBareReference}), by their pointer, with the `$ref` it
 * stands for. One inside another is the part of it it is. A `$ref` that points to anything but a
 * schema (a Parameter Object by mistake) is no target: moved, it would leave its place.
 */
function makeForeignTargets(openapi: OpenAPI) {
  const refs = new Set<string>()
  const collect = (ref: string) => {
    refs.add(ref)
    return ref
  }
  const schemas = new Set<unknown>()
  mapDocumentReferences(openapi, collect, schemas)
  for (const key of DEFINITIONS) {
    const definitions = Object.hasOwn(openapi, key)
      ? getByPointer(openapi, toPointer([key]))
      : undefined
    mapNamed(definitions, (schema) => mapSchemaReferences(schema, (ref) => ref, schemas))
  }
  const targets = new Map<string, readonly string[]>()
  const aliases = new Map<string, string>()
  // A Set also goes through what is added to it on the way: the `$ref`s in a moved schema.
  for (const ref of refs) {
    const tokens = parsePointer(ref)
    const target = getByPointer(openapi, ref)
    if (
      tokens !== undefined &&
      tokens.length > 0 &&
      !isUnder(tokens, ['components', 'schemas']) &&
      isRecord(target) &&
      schemas.has(target) &&
      !targets.has(toPointer(tokens)) &&
      !aliases.has(toPointer(tokens))
    ) {
      if (isBareReference(target) && typeof target.$ref === 'string') {
        aliases.set(toPointer(tokens), target.$ref)
        refs.add(target.$ref)
      } else {
        targets.set(toPointer(tokens), tokens)
        mapSchemaReferences(target, collect)
      }
    }
  }
  const all = [...targets.values()]
  return {
    targets: all.filter(
      (tokens) => !all.some((other) => other !== tokens && isUnder(tokens, other)),
    ),
    aliases,
  }
}

/** `ref`, or the `$ref` the bare `$ref` it points to stands for, through each in turn. */
function followAliases(
  ref: string,
  aliases: ReadonlyMap<string, string>,
  met: readonly string[] = [],
): string {
  const tokens = parsePointer(ref)
  const next = tokens === undefined ? undefined : aliases.get(toPointer(tokens))
  return next === undefined || met.includes(ref) ? ref : followAliases(next, aliases, [...met, ref])
}

/**
 * `openapi` with each schema a `$ref` of a schema points to outside `components.schemas` moved
 * there, and every `$ref` to it, or into it, pointing there: only the entries of
 * `components.schemas` are declared, so such a `$ref` would name a constant nothing declares.
 * Where the schema was, a `$ref` to its entry stands, unless it has a `$ref` of its own: a `$ref`
 * to a `$ref` is read by one level where a body's properties join the parameters. A `$ref` to a
 * bare `$ref` points where that one does instead, and nothing is moved for it. The entry is named after where the schema
 * was (`#/paths/~1pets/post/requestBody/content/application~1json/schema` is
 * `PathsPetsPostRequestBodyContentApplicationJson`), with a number after a name already taken,
 * and comes after the entries the document has, whose names stay as they are.
 */
export function hoistSchemas(openapi: OpenAPI): OpenAPI {
  const taken = new Set(Object.keys(openapi.components?.schemas ?? {}))
  const { targets, aliases } = makeForeignTargets(openapi)
  const moves = targets.map((tokens) => {
    const named = tokens.at(-1) === 'schema' ? tokens.slice(0, -1) : tokens
    const key = claimKey(toIdentifierPascalCase(named.join(' ')) || 'Schema', taken)
    taken.add(key)
    return { tokens, key, schema: getByPointer(openapi, toPointer(tokens)) }
  })
  if (moves.length === 0 && aliases.size === 0) return openapi
  const rewrite = (written: string) => {
    const ref = followAliases(written, aliases)
    const tokens = parsePointer(ref)
    const move = moves.find((entry) => tokens !== undefined && isUnder(tokens, entry.tokens))
    return tokens === undefined || move === undefined
      ? ref
      : toPointer(['components', 'schemas', move.key, ...tokens.slice(move.tokens.length)])
  }
  const placed = moves.reduce<unknown>(
    (document, { tokens, key, schema }) =>
      isRecord(schema) && schema.$ref !== undefined
        ? document
        : setAt(document, tokens, { $ref: toPointer(['components', 'schemas', key]) }),
    openapi,
  )
  const withEntries = setAt(placed, ['components', 'schemas'], {
    ...openapi.components?.schemas,
    ...Object.fromEntries(moves.map(({ key, schema }) => [key, schema])),
  })
  const rewritten = mapDocumentReferences(withEntries, rewrite)
  return isRecord(rewritten) ? { ...openapi, ...rewritten } : openapi
}

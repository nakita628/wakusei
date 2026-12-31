import { isDeepStrictEqual } from 'node:util'

import { Result } from 'effect'
import type {
  Header,
  OpenAPI,
  Operation,
  Parameter,
  PathItem,
  Reference,
  RequestBody,
  Responses,
  Schema,
} from 'oas-truth'
import { resolveParameter, resolveRequestBody, resolveResponse, schemaRefToName } from 'oas-truth'

/** The methods of a Path Item an oRPC route can declare. */
const HTTP_METHODS = ['get', 'head', 'post', 'put', 'delete', 'patch'] as const

/** The methods of a Path Item no oRPC route can declare, whose operations are skipped. */
const SKIPPED_METHODS = ['options', 'trace'] as const

type HttpMethod = (typeof HTTP_METHODS)[number]

/** A 2xx response of an operation, its `$ref`s resolved. */
export type SuccessResponse = {
  readonly status: number
  readonly description: string | undefined
  /**
   * Its headers, named in lower case as oRPC reads them. `Content-Type` is not one: OpenAPI
   * ignores a response header of that name.
   */
  readonly headers: readonly { readonly name: string; readonly header: Header }[]
  /** The schema of its JSON media type, `{}` for a body of another type only, else none. */
  readonly body: Schema | undefined
}

/** A 4xx or 5xx response of an operation, its `$ref` resolved. */
type ErrorResponse = {
  readonly status: number
  readonly description: string | undefined
  /** The schema of its JSON body (see {@link getErrorBodySchema}), else none. */
  readonly body: Schema | undefined
}

/** One procedure: an operation with its references resolved and its success response chosen. */
export type OperationInfo = {
  readonly method: HttpMethod
  /** OpenAPI path (`/posts/{postId}`), which is also oRPC's path syntax. */
  readonly path: string
  /** `getPostsPostId`: the procedure's export name, derived from method and path. */
  readonly name: string
  /** The document's `operationId`, which the route keeps for a document generated back. */
  readonly operationId: string | undefined
  readonly tags: readonly string[] | undefined
  readonly summary: string | undefined
  readonly description: string | undefined
  readonly deprecated: boolean | undefined
  readonly parameters: readonly Parameter[]
  readonly requestBody: RequestBody | undefined
  readonly successStatus: number
  readonly successDescription: string | undefined
  /** The schema of the success response's JSON media type (see {@link getJsonSchema}). */
  readonly output: Schema | undefined
  /** Every 2xx response, in the order of their statuses. */
  readonly successResponses: readonly SuccessResponse[]
  /**
   * Every response of a 4xx or 5xx status, in the order of their statuses. `default` and a
   * range (`4XX`) name no status, and are none of them.
   */
  readonly errorResponses: readonly ErrorResponse[]
  /**
   * Whether it is an OpenAPI 3.1 webhook: a request the API sends, whose payload the API
   * writes, so `readOnly` and `writeOnly` leave nothing out of it.
   */
  readonly isWebhook: boolean
}

/** `get` + `/posts/{postId}` → `getPostsPostId`. */
function makeName(method: HttpMethod, path: string) {
  const segments = path
    .replaceAll(/[^a-zA-Z0-9]+/gu, ' ')
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map((segment) => `${segment.charAt(0).toUpperCase()}${segment.slice(1)}`)
  return `${method}${segments.join('')}`
}

/**
 * `responses` with its `2XX` range (in any case) at the method's conventional success status,
 * when it declares no 2xx status: oRPC answers at one status, and the range covers it. A range
 * with content is at 200 rather than 204, which has no body. A declared 2xx status overrides
 * the range, which is then left as it is.
 */
function withSuccessRange(
  method: HttpMethod,
  responses: Operation['responses'] | undefined,
  openapi: OpenAPI,
) {
  if (responses === undefined) return undefined
  const entries = Object.entries(responses)
  const range = entries.find(([key]) => key.toUpperCase() === '2XX')
  const hasStatus = entries.some(([key]) => {
    const status = Number(key)
    return Number.isInteger(status) && status >= 200 && status < 300
  })
  if (range === undefined || hasStatus) return responses
  const resolved = resolveResponse(range[1], openapi)
  const hasContent = resolved.ok && Object.keys(resolved.value.content ?? {}).length > 0
  const status = makeSuccessStatus(method, undefined)
  return { ...responses, [String(status === 204 && hasContent ? 200 : status)]: range[1] }
}

/** The first 2xx response the operation declares, else the method's conventional one. */
function makeSuccessStatus(method: HttpMethod, responses: Operation['responses'] | undefined) {
  const declared = Object.keys(responses ?? {})
    .map(Number)
    .find((status) => status >= 200 && status < 300)
  if (declared !== undefined) return declared
  if (method === 'post') return 201
  if (method === 'delete') return 204
  return 200
}

/**
 * The responses of `responses` whose status is `from` or above and below `to`, in the order
 * of their statuses, each with its `$ref` followed to the Response Object it names (an alias
 * of `components.responses` with a description of its own too). A key that is no status
 * (`default`, `4XX`) and a reference that does not resolve are left out.
 */
function makeResponsesBetween(
  responses: Operation['responses'] | undefined,
  openapi: OpenAPI,
  from: number,
  to: number,
) {
  return Object.entries(responses ?? {})
    .map(([key, raw]) => ({ status: Number(key), resolved: resolveResponse(raw, openapi) }))
    .filter(({ status }) => Number.isInteger(status) && status >= from && status < to)
    .toSorted((a, b) => a.status - b.status)
    .flatMap(({ status, resolved }) => (resolved.ok ? [{ status, response: resolved.value }] : []))
}

/**
 * Whether a response header is one the output has: OpenAPI ignores a response header named
 * `Content-Type`, in any case.
 */
function isOutputHeader(name: string) {
  return name.toLowerCase() !== 'content-type'
}

/**
 * Every 2xx response of `responses`, in the order of their statuses (see {@link SuccessResponse}).
 * A header whose `$ref` cannot be followed is left out here: {@link makeUnresolvedHeaders} names
 * it, and the run stops on it.
 */
function makeSuccessResponses(
  responses: Operation['responses'] | undefined,
  openapi: OpenAPI,
): readonly SuccessResponse[] {
  return makeResponsesBetween(responses, openapi, 200, 300).map(({ status, response }) => {
    const headers = Object.entries(response.headers ?? {})
      .filter(([name]) => isOutputHeader(name))
      .flatMap(([name, raw]) => {
        const resolved = resolveHeader(openapi, raw)
        return 'header' in resolved ? [{ name: name.toLowerCase(), header: resolved.header }] : []
      })
    const hasContent = Object.keys(response.content ?? {}).length > 0
    return {
      status,
      description: response.description === '' ? undefined : response.description,
      headers,
      body: getJsonSchema(response.content) ?? (hasContent ? {} : undefined),
    }
  })
}

/** Every 4xx and 5xx response of `responses`, in the order of their statuses (see {@link ErrorResponse}). */
function makeErrorResponses(
  responses: Operation['responses'] | undefined,
  openapi: OpenAPI,
): readonly ErrorResponse[] {
  return makeResponsesBetween(responses, openapi, 400, 600).map(({ status, response }) => ({
    status,
    description: response.description === '' ? undefined : response.description,
    body: getErrorBodySchema(response.content),
  }))
}

/** oRPC's own defaults already say `OK` / `Created` / `No Content`. */
function makeSuccessDescription(response: Responses | undefined) {
  const description = response?.description
  if (description === undefined || description === '') return undefined
  return ['OK', 'Created', 'No Content'].includes(description) ? undefined : description
}

/**
 * `mediaType` without its parameters, in lower case: `application/json` of
 * `Application/JSON; charset=utf-8`, as oRPC reads the `content-type` of a body.
 */
function essenceOf(mediaType: string) {
  return mediaType.split(';')[0]?.trim().toLowerCase() ?? mediaType
}

/** Whether `mediaType` is one of `types`, in any case and with any parameters. */
function isMediaType(mediaType: string, types: readonly string[]) {
  return types.includes(essenceOf(mediaType))
}

/** The schema of the media type `key` of `content`. */
function schemaOf(content: { readonly [k: string]: unknown } | undefined, key: string | undefined) {
  const media = key === undefined ? undefined : content?.[key]
  if (typeof media !== 'object' || media === null || !('schema' in media)) return undefined
  const schema: Schema | undefined = media.schema ?? undefined
  return schema
}

/**
 * The schema of the JSON media type of `content`, for a request body, a response or a
 * parameter: `application/json`, else the first media type that is `application/json` with
 * parameters or in another case. A `+json` type (`application/problem+json`) is not one: oRPC
 * reads its body as a file.
 */
export function getJsonSchema(content: { readonly [k: string]: unknown } | undefined) {
  const key =
    content !== undefined && 'application/json' in content
      ? 'application/json'
      : Object.keys(content ?? {}).find((mediaType) => isMediaType(mediaType, ['application/json']))
  return schemaOf(content, key)
}

/**
 * The schema of the body of an error response: of its JSON media type (see
 * {@link getJsonSchema}), else of the first media type with the `+json` suffix
 * (`application/problem+json`). An error body is JSON either way: oRPC answers an error with
 * JSON, and its link reads an error of such a type as JSON once it is the
 * `errorResponseContentType` of the link and of the handler.
 */
function getErrorBodySchema(content: { readonly [k: string]: unknown } | undefined) {
  return (
    getJsonSchema(content) ??
    schemaOf(
      content,
      Object.keys(content ?? {}).find((mediaType) => essenceOf(mediaType).endsWith('+json')),
    )
  )
}

/** The form media types, whose body oRPC reads into an object of text values and files. */
const FORM_MEDIA_TYPES = ['multipart/form-data', 'application/x-www-form-urlencoded']

/**
 * The schema of a request body: of its JSON media type (see {@link getJsonSchema}), else of a
 * form one (`multipart/form-data`, `application/x-www-form-urlencoded`), whose values arrive
 * as text (`isForm`).
 */
export function getBodySchema(content: { readonly [k: string]: unknown } | undefined) {
  const json = getJsonSchema(content)
  if (json !== undefined) return { schema: json, isForm: false }
  const key = Object.keys(content ?? {}).find((mediaType) =>
    isMediaType(mediaType, FORM_MEDIA_TYPES),
  )
  const form = schemaOf(content, key)
  return form === undefined ? undefined : { schema: form, isForm: true }
}

function makeOperationInfos(
  path: string,
  pathItem: PathItem,
  openapi: OpenAPI,
  isWebhook: boolean,
): readonly OperationInfo[] {
  return HTTP_METHODS.flatMap((method) => {
    const operation = pathItem[method]
    if (operation === undefined) return []
    // A parameter, a request body and a response may each be a reference, and what it names
    // another one with a description of its own: each is followed to the Object it names.
    const resolve = (raw: readonly (Parameter | Reference)[] | undefined) =>
      (raw ?? []).flatMap((p) => {
        const resolved = resolveParameter(p, openapi)
        return resolved.ok ? [resolved.value] : []
      })
    // An operation-level parameter overrides the Path Item's one with the same name and location.
    // A header's name is the same in any case, as HTTP reads it (and oRPC's input names it in
    // lower case): `x-region` of the operation overrides `X-Region` of the Path Item.
    const parameters = [
      ...new Map(
        [...resolve(pathItem.parameters), ...resolve(operation.parameters)].map(
          (p) => [`${p.in}:${p.in === 'header' ? p.name.toLowerCase() : p.name}`, p] as const,
        ),
      ).values(),
    ]
    // A `2XX` range alone is the response at the conventional success status.
    const responses = withSuccessRange(method, operation.responses, openapi)
    const successStatus = makeSuccessStatus(method, responses)
    const successResponse = responses?.[String(successStatus)]
    const success =
      successResponse === undefined ? undefined : resolveResponse(successResponse, openapi)
    const requestBody =
      operation.requestBody === undefined
        ? undefined
        : resolveRequestBody(operation.requestBody, openapi)
    return [
      {
        method,
        path,
        name: makeName(method, path),
        operationId: operation.operationId,
        tags: operation.tags,
        summary: operation.summary,
        description: operation.description,
        deprecated: operation.deprecated,
        parameters,
        requestBody: requestBody?.ok === true ? requestBody.value : undefined,
        successStatus,
        successDescription: makeSuccessDescription(
          success?.ok === true ? success.value : undefined,
        ),
        output: getJsonSchema(success?.ok === true ? success.value.content : undefined),
        successResponses: makeSuccessResponses(responses, openapi),
        errorResponses: makeErrorResponses(responses, openapi),
        isWebhook,
      },
    ]
  })
}

/** Whether a key of `paths` is a path: one that starts with `x-` is a specification extension. */
function isPath(key: string): key is `/${string}` {
  return key.startsWith('/')
}

/** Whether `value` is an object, whose keys a JSON Pointer can name (an array's indexes too). */
function isRecord(value: unknown): value is { readonly [k: string]: unknown } {
  return typeof value === 'object' && value !== null
}

/** Whether `value` can be a Header Object, or a reference to one: an object, not an array. */
function isHeader(value: unknown): value is Header | Reference {
  return isRecord(value) && !Array.isArray(value)
}

/** Whether `value` can be a Path Item: an object, not an array. */
function isPathItem(value: unknown): value is PathItem {
  return isRecord(value) && !Array.isArray(value)
}

/**
 * The tokens of the local `$ref` `ref`, read as swagger-parser reads it: the fragment's
 * percent-encoding decoded once (kept as it is when malformed), then `~1` of each token as `/`
 * and `~0` as `~`. `[]` for the whole document, and `undefined` for a `$ref` into another
 * document, which the bundled document no longer has, or a fragment that is no JSON Pointer.
 */
export function parsePointer(ref: string): readonly string[] | undefined {
  if (!ref.startsWith('#')) return undefined
  const fragment = ref.slice(1)
  const pointer = Result.getOrElse(
    Result.try(() => decodeURIComponent(fragment)),
    () => fragment,
  )
  if (pointer === '') return []
  if (!pointer.startsWith('/')) return undefined
  return pointer
    .slice(1)
    .split('/')
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'))
}

/**
 * What the local `$ref` `ref` points to in `document` (see {@link parsePointer}). `undefined`
 * for a token the document does not have, and for a `$ref` into another document.
 */
export function getByPointer(document: unknown, ref: string) {
  return parsePointer(ref)?.reduce<unknown>(
    (value, token) => (isRecord(value) && Object.hasOwn(value, token) ? value[token] : undefined),
    document,
  )
}

/** A Path Item with its `$ref` followed, else why it cannot be. */
type ResolvedPathItem = { readonly pathItem: PathItem } | { readonly problem: string }

/**
 * `item` with its `$ref` followed, and the `$ref` of each Path Item that leads to in turn. A
 * field beside a `$ref` (another method, `parameters`) is kept with those of the Path Item it
 * points to, and is the one kept when both have it, which OpenAPI leaves undefined:
 * swagger-parser merges a `$ref` into another document so. `chain` holds the `$ref`s followed to
 * `item`, and one met again goes round in a cycle.
 */
function resolvePathItem(
  openapi: OpenAPI,
  item: PathItem,
  chain: readonly string[] = [],
): ResolvedPathItem {
  const { $ref: ref, ...own } = item
  if (typeof ref !== 'string') return { pathItem: item }
  const refs = [...chain, ref]
  if (chain.includes(ref)) return { problem: `${refs.join(' → ')} goes round in a cycle` }
  const target = getByPointer(openapi, ref)
  if (!isPathItem(target)) return { problem: `${refs.join(' → ')} points to no Path Item` }
  const resolved = resolvePathItem(openapi, target, refs)
  return 'problem' in resolved ? resolved : { pathItem: { ...resolved.pathItem, ...own } }
}

/** A Header Object with its `$ref` followed, else why it cannot be. */
type ResolvedHeader = { readonly header: Header } | { readonly problem: string }

/**
 * `raw` with its `$ref` followed, and the `$ref` of each header that leads to in turn: an
 * entry of `components.headers` may be a reference to another one, with a description of its
 * own, which the bundled document keeps as written. The description of the reference nearest
 * `raw` is the header's, as OpenAPI 3.1 says. `chain` holds the `$ref`s followed to `raw`, and
 * one met again goes round in a cycle.
 */
function resolveHeader(
  openapi: OpenAPI,
  raw: Header | Reference,
  chain: readonly string[] = [],
): ResolvedHeader {
  const ref = '$ref' in raw ? raw.$ref : undefined
  if (ref === undefined) return { header: raw }
  const refs = [...chain, ref]
  if (chain.includes(ref)) return { problem: `${refs.join(' → ')} goes round in a cycle` }
  const target = getByPointer(openapi, ref)
  if (!isHeader(target)) return { problem: `${refs.join(' → ')} points to no Header Object` }
  const resolved = resolveHeader(openapi, target, refs)
  return 'problem' in resolved || raw.description === undefined
    ? resolved
    : { header: { ...resolved.header, description: raw.description } }
}

/**
 * Every Path Item of `paths` and `webhooks` with the path it is served at, where the document
 * has it (`paths./orders`, `webhooks.orderShipped`) and its `$ref` followed (see
 * {@link resolvePathItem}): each path, then each OAS 3.1 webhook as `/<name>`. A document that
 * only has `webhooks` leaves `paths` out, and a key of `paths` that starts with `x-` is a
 * specification extension, whose value can be anything, not a path. A path without an object
 * (`/pets:` alone) has no operations.
 */
function makePathItemEntries(openapi: OpenAPI) {
  const paths = openapi.paths ?? {}
  const items: readonly (readonly [string, string, unknown])[] = [
    ...Object.keys(paths)
      .filter(isPath)
      .map((path) => [path, `paths.${path}`, paths[path]] as const),
    ...Object.entries(openapi.webhooks ?? {}).map(
      ([name, pathItem]) => [`/${name}`, `webhooks.${name}`, pathItem] as const,
    ),
  ]
  return items.flatMap(([path, source, raw]) =>
    isPathItem(raw) ? [{ path, source, resolved: resolvePathItem(openapi, raw) }] : [],
  )
}

/** Each Path Item of {@link makePathItemEntries} whose `$ref` could be followed. */
function makePathItems(openapi: OpenAPI) {
  return makePathItemEntries(openapi).flatMap(({ path, source, resolved }) =>
    'pathItem' in resolved ? [{ path, source, pathItem: resolved.pathItem }] : [],
  )
}

/**
 * Each Path Item whose `$ref` cannot be followed to a Path Item of the document, as `paths./pets:
 * #/components/pathItems/A → #/components/pathItems/A goes round in a cycle`. Read as a Path
 * Item without operations, its procedures would look as if they had left the document, and the
 * merge would remove their handlers.
 */
export function makeUnresolvedPathItems(openapi: OpenAPI) {
  return makePathItemEntries(openapi).flatMap(({ source, resolved }) =>
    'problem' in resolved ? [`${source}: ${resolved.problem}`] : [],
  )
}

/**
 * Each header of a 2xx response whose `$ref` cannot be followed to a Header Object of the
 * document, as `paths./pets.post.responses.201.headers.Location: #/components/headers/A →
 * #/components/headers/A goes round in a cycle`. Left out of the output, a required header
 * would no longer be checked, and its value would be dropped from what the handler returns.
 */
export function makeUnresolvedHeaders(openapi: OpenAPI) {
  return makePathItems(openapi).flatMap(({ source, pathItem }) =>
    HTTP_METHODS.flatMap((method) =>
      makeResponsesBetween(
        withSuccessRange(method, pathItem[method]?.responses, openapi),
        openapi,
        200,
        300,
      ).flatMap(({ status, response }) =>
        Object.entries(response.headers ?? {})
          .filter(([name]) => isOutputHeader(name))
          .flatMap(([name, raw]) => {
            const resolved = resolveHeader(openapi, raw)
            return 'problem' in resolved
              ? [`${source}.${method}.responses.${status}.headers.${name}: ${resolved.problem}`]
              : []
          }),
      ),
    ),
  )
}

/** Keywords that describe a schema without changing the values it accepts. */
const ANNOTATIONS = new Set([
  'title',
  'description',
  'example',
  'examples',
  '$comment',
  'externalDocs',
  'xml',
  'deprecated',
])

/** Keywords whose value is a schema, or an array of schemas. */
const SUBSCHEMAS = new Set([
  'items',
  'prefixItems',
  'additionalProperties',
  'unevaluatedProperties',
  'unevaluatedItems',
  'contains',
  'propertyNames',
  'not',
  'if',
  'then',
  'else',
  'allOf',
  'anyOf',
  'oneOf',
  'contentSchema',
])

/** Keywords whose value maps names to schemas. */
const SCHEMA_MAPS = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  '$defs',
  'definitions',
])

/**
 * `schema` as the values it accepts: a `$ref` of `components.schemas` replaced by its component
 * (once on a path, so a cycle stays a `$ref`), and annotations and `x-` extensions left out.
 */
function makeComparable(schema: unknown, openapi: OpenAPI, seen: ReadonlySet<string>): unknown {
  if (Array.isArray(schema)) return schema.map((item) => makeComparable(item, openapi, seen))
  if (typeof schema !== 'object' || schema === null) return schema
  const entries: readonly (readonly [string, unknown])[] = Object.entries(schema)
  const $ref = entries.find(([key]) => key === '$ref')?.[1]
  const name =
    typeof $ref === 'string' && $ref.startsWith('#/components/schemas/')
      ? schemaRefToName($ref)
      : undefined
  const component =
    name === undefined || seen.has(name) ? undefined : openapi.components?.schemas?.[name]
  const keywords = entries.flatMap(([key, value]): [string, unknown][] => {
    if (key === '$ref' || ANNOTATIONS.has(key) || key.startsWith('x-')) return []
    if (SUBSCHEMAS.has(key)) return [[key, makeComparable(value, openapi, seen)]]
    if (SCHEMA_MAPS.has(key) && typeof value === 'object' && value !== null) {
      return [
        [
          key,
          Object.fromEntries(
            Object.entries(value).map(([entry, sub]) => [
              entry,
              makeComparable(sub, openapi, seen),
            ]),
          ),
        ],
      ]
    }
    return [[key, value]]
  })
  if (name === undefined || component === undefined) {
    return Object.fromEntries($ref === undefined ? keywords : [['$ref', $ref], ...keywords])
  }
  const resolved = makeComparable(component, openapi, new Set([...seen, name]))
  // A `$ref` with keywords beside it checks both.
  return keywords.length === 0 ? resolved : { allOf: [resolved, Object.fromEntries(keywords)] }
}

/**
 * Each request body without `application/json` whose JSON media types with parameters or in
 * another case have schemas that differ, as `paths./items.post.requestBody: application/json;
 * profile=small, application/json; profile=large`. Schemas that differ only in annotations, or
 * in a `$ref` to a component that is the same, are not different (see {@link makeComparable}).
 * oRPC reads each of them as JSON, and a procedure has one input validator: taking the first
 * (see {@link getJsonSchema}) would check a request of another type against a schema that is
 * not its own.
 */
export function makeConflictingJsonBodies(openapi: OpenAPI) {
  return makePathItems(openapi).flatMap(({ source, pathItem }) =>
    HTTP_METHODS.flatMap((method) => {
      const raw = pathItem[method]?.requestBody
      const resolved = raw === undefined ? undefined : resolveRequestBody(raw, openapi)
      const content = resolved?.ok === true ? resolved.value.content : undefined
      if (content === undefined || 'application/json' in content) return []
      const types = Object.keys(content).filter((mediaType) =>
        isMediaType(mediaType, ['application/json']),
      )
      const [first, ...rest] = types.map((mediaType) =>
        makeComparable(schemaOf(content, mediaType), openapi, new Set()),
      )
      return rest.every((schema) => isDeepStrictEqual(schema, first))
        ? []
        : [`${source}.${method}.requestBody: ${types.join(', ')}`]
    }),
  )
}

/** Every path operation, then every webhook (see {@link makePathItems}). */
export function makeOperations(openapi: OpenAPI) {
  return makeUniqueNames(
    makePathItems(openapi).flatMap(({ path, source, pathItem }) =>
      makeOperationInfos(path, pathItem, openapi, source.startsWith('webhooks.')),
    ),
  )
}

/**
 * The operations no oRPC route can declare, OPTIONS and TRACE, which have no procedure: as
 * `OPTIONS /files/{id}`, for the run to say what it left out.
 */
export function makeSkippedOperations(openapi: OpenAPI) {
  return makePathItems(openapi).flatMap(({ path, pathItem }) =>
    SKIPPED_METHODS.filter((method) => pathItem[method] !== undefined).map(
      (method) => `${method.toUpperCase()} ${path}`,
    ),
  )
}

/**
 * The routes two operations share, which no server serves both of: oRPC routes a request to
 * the first procedure of its method and path. Each is `POST /orders: paths./orders.post and
 * webhooks.orders.post`, for the run to name. Keys of `paths` and of `webhooks` are unique, so
 * this is a webhook served at the path of an operation of `paths` (`orders` beside `/orders`).
 */
export function makeSharedRoutes(openapi: OpenAPI) {
  const routes = makePathItems(openapi).flatMap(({ path, source, pathItem }) =>
    HTTP_METHODS.filter((method) => pathItem[method] !== undefined).map((method) => ({
      route: `${method.toUpperCase()} ${path}`,
      source: `${source}.${method}`,
    })),
  )
  return [...Map.groupBy(routes, (entry) => entry.route)].flatMap(([route, entries]) =>
    entries.length > 1 ? [`${route}: ${entries.map((entry) => entry.source).join(' and ')}`] : [],
  )
}

/** `name` followed by the first number from `n` on that none of `taken` has. */
function numbered(name: string, taken: ReadonlySet<string>, n: number): string {
  return taken.has(`${name}${n}`) ? numbered(name, taken, n + 1) : `${name}${n}`
}

/**
 * A name is the method and the words of the path, so paths that differ only in what is not a
 * word spell the same one: `/groups/{id}/epics` and `/groups/{id}/-/epics`, `/service-types`
 * and `/service_types`, `/file` and `/file/*`, a path and the same path with a trailing `/`.
 * Each name is an export and a key of the contract, so every operation after the first of such
 * a group gets a number: `getGroupsIdEpics`, `getGroupsIdEpics2`.
 *
 * The first is the shortest path, then the one that sorts first, not the first in the
 * document: reordering the document must not hand one operation's name, and with it the
 * handler already written under that name, to another. A number is skipped when another
 * operation already spells that name (`/groups/{id}/epics2`).
 */
function makeUniqueNames(operations: readonly OperationInfo[]): readonly OperationInfo[] {
  const groups = Map.groupBy(operations, (operation) => operation.name)
  if (groups.size === operations.length) return operations
  // Every operation after the first of its group, in the order the numbers are handed out.
  const later = [...groups.values()].flatMap((group) =>
    group
      .toSorted((a, b) =>
        a.path.length === b.path.length
          ? a.path < b.path
            ? -1
            : 1
          : a.path.length - b.path.length,
      )
      .slice(1),
  )
  const { renamed } = later.reduce(
    (acc, operation) => {
      const name = numbered(operation.name, acc.taken, 2)
      return {
        taken: new Set([...acc.taken, name]),
        renamed: new Map([...acc.renamed, [operation, name]]),
      }
    },
    { taken: new Set(groups.keys()), renamed: new Map<OperationInfo, string>() },
  )
  return operations.map((operation) => {
    const name = renamed.get(operation)
    return name === undefined ? operation : { ...operation, name }
  })
}

/**
 * The first segment of a path in kebab case, the base name of its handler file: every run of
 * what is no letter, mark or digit (in any script, read as NFC) is a word break, and so is a change from lower to
 * upper case, a run of capitals followed by a lowercase letter ending before its last capital.
 * `/realTimeEvents` → `real-time-events`, `/user_profiles` → `user-profiles`,
 * `/userAPIKeys` → `user-api-keys`, `/ユーザー` → `ユーザー`; a path that starts with a parameter (or
 * `/`) → `root`. `index` is the barrel, so a resource of that name → `index-resource`.
 */
export function makeResourceName(path: string) {
  const first = path.split('/').find(Boolean)
  if (first === undefined || first.startsWith('{')) return 'root'
  const name = first
    .normalize('NFC')
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replaceAll(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1-$2')
    .replaceAll(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1-$2')
    .replaceAll(/^-+|-+$/gu, '')
    .toLowerCase()
  if (name === '') return 'root'
  return name === 'index' ? 'index-resource' : name
}

/** Operations grouped by resource: one handler file per group. */
export function makeOperationGroups(operations: readonly OperationInfo[]) {
  return Map.groupBy(operations, (operation) => makeResourceName(operation.path))
}

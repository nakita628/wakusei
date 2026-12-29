import type { Direction, ParamIn, Parameter, Schema } from 'oas-truth'
import {
  directionSchema,
  isParamStyle,
  makeAdapter,
  makeSchemaReplacements,
  makeSchemaVarName,
  schemaRefToName,
} from 'oas-truth'

import { getErrorCode } from '../helper/errors.js'
import type { SchemaLib } from '../helper/library.js'
import { getLibrary } from '../helper/library.js'
import type { OperationInfo, SuccessResponse } from '../helper/operations.js'
import { getBodySchema, getJsonMediaType, getJsonSchema } from '../helper/operations.js'
import { inlineReferences, isAnnotation, isBareReference } from '../helper/references.js'

type ProcedureContext = {
  readonly lib: SchemaLib
  /** `components.schemas`, for the properties of a `$ref` body merged into the input. */
  readonly schemas: { readonly [k: string]: Schema } | undefined
  /** `components.schemas` key → declared identifier (`makeSchemaIdentifiers`). */
  readonly identifiers: ReadonlyMap<string, string>
  /** Prepended to every route path (`/api/v1`). */
  readonly prefix: string | undefined
}

/**
 * The stub of a handler, for the merge to fill: an empty body, for the user to write. It takes
 * `input` only when the operation has one: an argument no body can use is not written.
 */
function makeStubHandler(operation: OperationInfo, context: ProcedureContext) {
  const head = makeInput(operation, context).code === '' ? 'async()=>' : 'async({input})=>'
  return `.handler(${head}{})`
}

/**
 * `schema` as `direction` reads it, as OpenAPI says: a required property marked `readOnly` may
 * be left out of a request, and one marked `writeOnly` out of a response. A component that
 * reads otherwise is named by its form for the direction (`PetRequest`), which the schemas
 * declare beside it (`PetRequestSchema`).
 */
function directed(schema: Schema, direction: Direction | undefined, context: ProcedureContext) {
  return direction === undefined ? schema : directionSchema(schema, direction, context.schemas)
}

/**
 * The direction `operation` sends its input or its output in: none for a webhook. The API
 * sends its payload and the receiver the reply, the other way round from an operation, so
 * neither `readOnly` nor `writeOnly` leaves a property out of them: the document's schemas
 * hold as they are, as they did before the directions were read.
 */
function directionOf(operation: OperationInfo, direction: Direction) {
  return operation.isWebhook ? undefined : direction
}

/** The slot of a JSON value sent with `direction`, which reads its schemas for that direction. */
const SLOTS = { request: 'request-content', response: 'response-content' } as const

/**
 * `schema` as the expression `toExpression` writes, in which a reference names the identifier
 * its component is declared under, as a component's own declaration does: `User2Schema` for
 * `User` beside `user`, whose names collide. A `direction` reads it as {@link directed} does.
 */
function makeExpression(
  schema: Schema,
  context: ProcedureContext,
  toExpression: ReturnType<typeof makeAdapter>['toExpression'],
  direction?: Direction,
) {
  const options = {
    identifiers: context.identifiers,
    ...(context.schemas !== undefined && { schemas: context.schemas }),
    ...(direction !== undefined && { slot: SLOTS[direction] }),
  }
  // A `$ref` with keywords beside it is read as a whole, which an `allOf` of it is.
  const whole = schema.$ref === undefined ? schema : { allOf: [schema] }
  const adapter = { ...makeAdapter(context.lib), toExpression }
  return (
    makeSchemaReplacements({ schema: whole }, adapter, options).get(whole) ?? toExpression(schema)
  )
}

/**
 * The declared schema a bare `$ref` points at, or the schema as an expression, as `direction`
 * reads it (see {@link directed}). A `$ref` with a keyword beside it that checks a value
 * (`required: [name]`) checks that too.
 */
function makeSchemaExpression(
  schema: Schema,
  context: ProcedureContext,
  direction: Direction | undefined,
) {
  const read = directed(schema, direction, context)
  const declared =
    read.$ref !== undefined && isBareReference(read)
      ? makeSchemaVarName(read.$ref, context.identifiers)
      : undefined
  return (
    declared ?? makeExpression(schema, context, makeAdapter(context.lib).toExpression, direction)
  )
}

/**
 * The schema of a value that arrives as text (a parameter, a response header, a form body or
 * one of its values) as an expression that reads it: `"3"` for an integer. A component is
 * declared for a JSON value, which `"3"` is not, so a `$ref` is read through the schema it
 * points to, as if that were written in its place. One that reads its text as its declaration
 * reads a JSON value (a string, an `enum` of strings) stays the declared schema.
 */
function makeTextExpression(
  schema: Schema,
  context: ProcedureContext,
  paramIn: ParamIn,
  style: ReturnType<typeof makeParameterOptions>,
  direction: Direction | undefined,
) {
  const { toExpression } = makeAdapter(context.lib)
  const inlined = inlineReferences(
    schema,
    context.schemas ?? {},
    (component) => toExpression(component, paramIn, style) === toExpression(component),
  )
  return makeExpression(directed(inlined, direction, context), context, (named, _, options) =>
    toExpression(named, paramIn, { ...options, ...style }),
  )
}

/**
 * The route of an operation, as OpenAPI metadata: the builders of oRPC 2 have no `.route`.
 */
function makeRoute(
  operation: OperationInfo,
  prefix: string | undefined,
  structure: { readonly isDetailedInput: boolean; readonly isDetailedOutput: boolean },
) {
  const parts = [
    `method:${JSON.stringify(operation.method.toUpperCase())}`,
    `path:${JSON.stringify(prefix === undefined ? operation.path : `${prefix}${operation.path}`)}`,
    ...(operation.operationId !== undefined && operation.operationId !== ''
      ? [`operationId:${JSON.stringify(operation.operationId)}`]
      : []),
    ...(operation.tags !== undefined && operation.tags.length > 0
      ? [`tags:${JSON.stringify(operation.tags)}`]
      : []),
    ...(operation.summary !== undefined && operation.summary !== ''
      ? [`summary:${JSON.stringify(operation.summary)}`]
      : []),
    ...(operation.description !== undefined && operation.description !== ''
      ? [`description:${JSON.stringify(operation.description)}`]
      : []),
    ...(operation.deprecated === true ? ['deprecated:true'] : []),
    // A detailed output says its statuses, and their descriptions, itself.
    ...(structure.isDetailedOutput || operation.successStatus === 200
      ? []
      : [`successStatus:${operation.successStatus}`]),
    ...(structure.isDetailedOutput || operation.successDescription === undefined
      ? []
      : [`successDescription:${JSON.stringify(operation.successDescription)}`]),
    ...(structure.isDetailedInput ? ['inputStructure:"detailed"'] : []),
    ...(structure.isDetailedOutput ? ['outputStructure:"detailed"'] : []),
  ]
  return `.meta(openapi({${parts.join(',')}}))`
}

/** The headers OpenAPI ignores as parameters: the request's body and authorization say them. */
const IGNORED_HEADERS = new Set(['accept', 'content-type', 'authorization'])

/** Whether `parameter` is a header OpenAPI ignores (`Accept`, `Content-Type`, `Authorization`). */
function isIgnoredHeader(parameter: Parameter) {
  return parameter.in === 'header' && IGNORED_HEADERS.has(parameter.name.toLowerCase())
}

/**
 * A parameter carries either `schema` or a `content` map; without either it accepts
 * anything rather than leaving the generator a hole. A boolean `schema` (OpenAPI 3.1) is the
 * schema it stands for: `true` takes any value, as `{}` does, and `false` takes none.
 */
function makeParameterSchema(parameter: Pick<Parameter, 'schema' | 'content'>): Schema {
  if (typeof parameter.schema === 'boolean') return parameter.schema ? {} : { not: {} }
  return parameter.schema ?? getJsonSchema(parameter.content) ?? {}
}

/**
 * The parameter's own `style`, `explode` and `allowEmptyValue`, which decide how its text is
 * split; a `style` schema-truth does not read is left out, as oas-truth's builder does.
 */
function makeParameterOptions(parameter: Pick<Parameter, 'style' | 'explode' | 'allowEmptyValue'>) {
  return {
    ...(parameter.style !== undefined &&
      isParamStyle(parameter.style) && { style: parameter.style }),
    ...(parameter.explode !== undefined && { explode: parameter.explode }),
    ...(parameter.allowEmptyValue !== undefined && { allowEmptyValue: parameter.allowEmptyValue }),
  }
}

/**
 * The options of a request parameter (see {@link makeParameterOptions}): one given by a JSON
 * `content` instead of `schema` has its `contentType`, so that its text is parsed as JSON
 * before the check.
 */
function makeRequestParameterOptions(parameter: Parameter) {
  const contentType =
    parameter.schema === undefined ? getJsonMediaType(parameter.content) : undefined
  return {
    ...makeParameterOptions(parameter),
    ...(contentType !== undefined && { contentType }),
  }
}

/**
 * The keywords of an object body whose properties join the parameters' fields, beside the
 * annotations: any other keyword checks the object as a whole (a `oneOf` of its keys,
 * `minProperties`, `dependentRequired`), which fields one by one do not. `additionalProperties`
 * is not checked there: the parameters are in the same object.
 */
const JOINABLE = new Set(['type', 'properties', 'required', 'additionalProperties'])

/** Whether `type` lets a schema be an object and nothing else. */
function isObjectType(type: Schema['type']) {
  return type === undefined || [type].flat().every((each) => each === 'object')
}

/**
 * Whether the properties of a body can join the parameters' fields: it has properties, it is
 * an object and nothing else, every keyword of it (of its component, for a `$ref`, and beside
 * the `$ref`) is one the fields check, and every key its `required` names is one of its
 * properties. A key with no property has no field to require it: `required: [payload]` beside
 * no `payload` property would let a request without `payload` through, and drop its value.
 *
 * `properties` beside a `$ref` check a body together with the schema it points to: the fields
 * are built from the properties of one schema, so such a body is not joined, and both schemas
 * apply to it as a whole. So it is for a component with `properties` beside a `$ref` of its own
 * (`Extended`, which adds a `title` to `Base`): the fields would leave out those of `Base`.
 */
function isJoinable(body: Schema, resolved: Schema | undefined) {
  if (resolved?.properties === undefined || resolved.$ref !== undefined) return false
  if (body.$ref !== undefined && body.properties !== undefined) return false
  const { properties } = resolved
  return [body, resolved].every(
    (schema) =>
      isObjectType(schema.type) &&
      Object.keys(schema).every(
        (key) => key === '$ref' || JOINABLE.has(key) || isAnnotation(key),
      ) &&
      (schema.required ?? []).every((key) => Object.hasOwn(properties, key)),
  )
}

/** The methods whose compact input oRPC reads from the query, having no body. */
const QUERY_INPUT_METHODS: ReadonlySet<string> = new Set(['get', 'head'])

/**
 * Whether oRPC's compact input loses a parameter: it reads the query of a GET or HEAD request
 * only (the body of any other), and a path parameter takes the place of a query parameter or a
 * body property of its name. The request keeps its parts then.
 */
function isLostInCompact(
  method: OperationInfo['method'],
  parameters: readonly { readonly key: string; readonly location: 'path' | 'query' | 'header' }[],
  bodyKeys: readonly string[],
) {
  const query = parameters.filter((parameter) => parameter.location === 'query')
  if (query.length > 0 && !QUERY_INPUT_METHODS.has(method)) return true
  const path = new Set(
    parameters
      .filter((parameter) => parameter.location === 'path')
      .map((parameter) => parameter.key),
  )
  return [...query.map((parameter) => parameter.key), ...bodyKeys].some((key) => path.has(key))
}

/** Later fields whose key already appeared are dropped: a parameter wins over a body property. */
function dedupeFields(fields: readonly { readonly key: string; readonly code: string }[]) {
  return fields
    .filter((field, index) => fields.findIndex((other) => other.key === field.key) === index)
    .map((field) => field.code)
}

/**
 * The procedure's input: path, query and header parameters (coerced from the wire, and split
 * by their `style`, by schema-truth) and the body, JSON or a form. A body alone is the input as
 * it is; next to parameters, its properties join theirs in one object.
 *
 * A body that has no properties to join them with (an array, a string, a `oneOf`, an object
 * of `additionalProperties` only), one that requires a key it has no property for, one that
 * checks its properties together or has `properties` beside its `$ref`, or beside that of its
 * component (see {@link isJoinable}), and parameters the compact input would lose (see
 * {@link isLostInCompact}) keep the request in its parts instead, which is oRPC's `detailed`
 * input structure: `{params:{…},query:{…},body:…}`, each part present when the operation has
 * it, and `body` required when the request body is. An optional body that requires a key does
 * too, and one that is the whole input may be absent.
 */
function makeInput(operation: OperationInfo, context: ProcedureContext) {
  const library = getLibrary(context.lib)
  const direction = directionOf(operation, 'request')
  // Path parameters come first, as the path reads; a path parameter is always required. A
  // header is named in lower case, as oRPC reads the headers.
  const parameterFields = (['path', 'query', 'header'] as const).flatMap((location) =>
    operation.parameters
      .filter((parameter) => parameter.in === location && !isIgnoredHeader(parameter))
      .map((parameter) => {
        const key = location === 'header' ? parameter.name.toLowerCase() : parameter.name
        const isRequired = location === 'path' || parameter.required === true
        return {
          key,
          location,
          isRequired,
          code: library.field(
            key,
            makeTextExpression(
              makeParameterSchema(parameter),
              context,
              location,
              makeRequestParameterOptions(parameter),
              direction,
            ),
            isRequired,
          ),
        }
      }),
  )
  const requestBody = getBodySchema(operation.requestBody?.content)
  const body = requestBody?.schema
  // The values of a form are read as query parameters are; a `format: binary` one is a file.
  const expressionOf = (schema: Schema) =>
    requestBody?.isForm === true
      ? makeTextExpression(schema, context, 'query', {}, direction)
      : makeSchemaExpression(schema, context, direction)
  const isBodyRequired = operation.requestBody?.required === true
  if (body !== undefined && parameterFields.length === 0) {
    const expression = expressionOf(body)
    return {
      code: `.input(${isBodyRequired ? expression : library.optional(expression)})`,
      isDetailed: false,
    }
  }
  const component = body?.$ref === undefined ? body : context.schemas?.[schemaRefToName(body.$ref)]
  // The body and its component as a request reads them: a `readOnly` property not required.
  const read = body === undefined ? undefined : directed(body, direction, context)
  const resolved = component === undefined ? undefined : directed(component, direction, context)
  // A `required` beside a `$ref` requires keys of its component too.
  const required = new Set([...(resolved?.required ?? []), ...(read?.required ?? [])])
  if (
    (read !== undefined && !isJoinable(read, resolved)) ||
    // Joined, the keys an optional body requires would be required on a call without it.
    (body !== undefined && !isBodyRequired && required.size > 0) ||
    isLostInCompact(operation.method, parameterFields, Object.keys(resolved?.properties ?? {})) ||
    // The headers are in the detailed input only.
    parameterFields.some((field) => field.location === 'header')
  ) {
    const parts = (
      [
        ['path', 'params'],
        ['query', 'query'],
        ['header', 'headers'],
      ] as const
    ).flatMap(([location, key]) => {
      const fields = parameterFields.filter((field) => field.location === location)
      return fields.length === 0
        ? []
        : [
            library.field(
              key,
              library.object(dedupeFields(fields)),
              fields.some((field) => field.isRequired),
            ),
          ]
    })
    const bodyField =
      body === undefined
        ? []
        : [
            // oRPC hands over `body: undefined` when none is sent.
            isBodyRequired
              ? library.field('body', expressionOf(body), true)
              : library.optionalField('body', expressionOf(body)),
          ]
    return { code: `.input(${library.object([...parts, ...bodyField])})`, isDetailed: true }
  }
  // Each property is read for a request as its own schema, as the component reads it there.
  const bodyFields = Object.entries(component?.properties ?? {}).map(([key, property]) => ({
    key,
    code: library.field(key, expressionOf(property), required.has(key)),
  }))
  const fields = dedupeFields([...parameterFields, ...bodyFields])
  return {
    code: fields.length > 0 ? `.input(${library.object(fields)})` : '',
    isDetailed: false,
  }
}

/** Whether one of the headers of `response` is required. */
function hasRequiredHeader(response: SuccessResponse) {
  return response.headers.some(({ header }) => header.required === true)
}

/**
 * Whether the output is oRPC's detailed one, `{ status, headers, body }` per 2xx response:
 * when the operation has several, or one with a required header. The compact output, the
 * body alone at one status, cannot say either.
 */
function isDetailedOutput(operation: OperationInfo) {
  return operation.successResponses.length > 1 || operation.successResponses.some(hasRequiredHeader)
}

/**
 * The procedure's output: the body of its success response, or, when the output is detailed
 * (see {@link isDetailedOutput}), a union of each 2xx response's `status` (with its
 * description, for a document generated back), `headers` (read from their text, as header
 * parameters are) and `body`.
 */
function makeOutput(operation: OperationInfo, context: ProcedureContext) {
  if (!isDetailedOutput(operation)) {
    return operation.output === undefined
      ? ''
      : `.output(${makeSchemaExpression(operation.output, context, directionOf(operation, 'response'))})`
  }
  const adapter = makeAdapter(context.lib)
  const library = getLibrary(context.lib)
  const direction = directionOf(operation, 'response')
  const members = operation.successResponses.map((response) => {
    const status = adapter.toExpression({
      const: response.status,
      ...(response.description !== undefined && { description: response.description }),
    })
    const headers = response.headers.map(({ name, header }) =>
      library.field(
        name,
        makeTextExpression(
          makeParameterSchema(header),
          context,
          'header',
          makeParameterOptions(header),
          direction,
        ),
        header.required === true,
      ),
    )
    return library.object([
      library.field('status', status, true),
      ...(headers.length > 0
        ? [library.field('headers', library.object(headers), hasRequiredHeader(response))]
        : []),
      ...(response.body === undefined
        ? []
        : [library.field('body', makeSchemaExpression(response.body, context, direction), true)]),
    ])
  })
  return `.output(${library.union(members)})`
}

/**
 * The procedure's typed errors: one per 4xx and 5xx response, under the code oRPC answers its
 * status with (`NOT_FOUND` for 404, see {@link getErrorCode}). Its `message` is the
 * description of the response, which a document generated back describes the response with,
 * and its `data` the JSON body. A status no code answers with (423) has none.
 */
function makeErrors(operation: OperationInfo, context: ProcedureContext) {
  const entries = operation.errorResponses.flatMap((response) => {
    const code = getErrorCode(response.status)
    if (code === undefined) return []
    const fields = [
      ...(response.description === undefined
        ? []
        : [`message:${JSON.stringify(response.description)}`]),
      ...(response.body === undefined
        ? []
        : [
            `data:${makeSchemaExpression(response.body, context, directionOf(operation, 'response'))}`,
          ]),
    ]
    return [`${code}:{${fields.join(',')}}`]
  })
  return entries.length === 0 ? '' : `.errors({${entries.join(',')}})`
}

function makeChain(operation: OperationInfo, context: ProcedureContext) {
  const input = makeInput(operation, context)
  const route = makeRoute(operation, context.prefix, {
    isDetailedInput: input.isDetailed,
    isDetailedOutput: isDetailedOutput(operation),
  })
  return `${route}${input.code}${makeOutput(operation, context)}${makeErrors(operation, context)}`
}

/** `@orpc/server` procedures, each with a stub handler for the merge to fill. */
export function makeServerProcedures(
  operations: readonly OperationInfo[],
  context: ProcedureContext,
) {
  return operations
    .map(
      (operation) =>
        `export const ${operation.name}=os${makeChain(operation, context)}${makeStubHandler(operation, context)}`,
    )
    .join('\n\n')
}

/** One `@orpc/contract` router over every operation, each procedure inline, `as const`. */
export function makeContract(operations: readonly OperationInfo[], context: ProcedureContext) {
  if (operations.length === 0) return ''
  const entries = operations.map(
    (operation) => `${operation.name}:oc${makeChain(operation, context)}`,
  )
  return `export const contract={${entries.join(',')}} as const`
}

/** The implementer the handler stubs of a contract start from, as the generator writes it. */
export const IMPLEMENTER = 'const os=implement(contract)'

/**
 * Handler stubs implementing the contract's procedures, from `os`: the one the module of
 * {@link makeImplementerModule} exports, when `isShared`, or one of their own.
 */
export function makeContractImplementations(
  operations: readonly OperationInfo[],
  context: ProcedureContext,
  isShared = false,
) {
  const handlers = operations
    .map(
      (operation) =>
        `export const ${operation.name}=os.${operation.name}${makeStubHandler(operation, context)}`,
    )
    .join('\n')
  return isShared ? handlers : `${IMPLEMENTER}\n\n${handlers}`
}

/**
 * The module the handler stubs of a contract share their implementer from: `os` alone, which
 * they import. The rest of the module is the user's.
 */
export function makeImplementerModule() {
  return `export ${IMPLEMENTER}`
}

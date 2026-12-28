import { type, scope } from 'arktype'

export const PostStatusSchema = type("'draft' | 'published'")

export type PostStatusSchema = typeof PostStatusSchema.infer

export const PostSchema = scope({
  PostStatusSchema: PostStatusSchema,
  PostSchema: {
    id: 'number.integer >= 1',
    title: type('string').narrow(
      (data, ctx) =>
        globalThis.Array.from(data).length >= 1 ||
        ctx.reject({
          code: 'minLength',
          rule: 1,
          actual: globalThis.String(globalThis.Array.from(data).length),
        }),
    ),
    status: 'PostStatusSchema',
    'replies?': 'PostSchema[]',
    'author?': 'AuthorSchema',
  },
  AuthorSchema: [
    { 'name?': 'string', 'posts?': 'PostSchema[]' },
    '&',
    [
      'object',
      ':',
      (data, ctx) =>
        (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
    ],
  ],
}).export().PostSchema

export type PostSchema = typeof PostSchema.infer

export const AuthorSchema = scope({
  PostStatusSchema: PostStatusSchema,
  PostSchema: {
    id: 'number.integer >= 1',
    title: type('string').narrow(
      (data, ctx) =>
        globalThis.Array.from(data).length >= 1 ||
        ctx.reject({
          code: 'minLength',
          rule: 1,
          actual: globalThis.String(globalThis.Array.from(data).length),
        }),
    ),
    status: 'PostStatusSchema',
    'replies?': 'PostSchema[]',
    'author?': 'AuthorSchema',
  },
  AuthorSchema: [
    { 'name?': 'string', 'posts?': 'PostSchema[]' },
    '&',
    [
      'object',
      ':',
      (data, ctx) =>
        (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
    ],
  ],
}).export().AuthorSchema

export type AuthorSchema = typeof AuthorSchema.infer

export const NodeSchema = scope({
  NodeSchema: [
    { 'children?': 'NodeSchema[]' },
    '&',
    [
      'object',
      ':',
      (data, ctx) =>
        (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
    ],
  ],
}).export().NodeSchema

export type NodeSchema = typeof NodeSchema.infer

export const CreatePostSchema = type({ title: 'string' })

export type CreatePostSchema = typeof CreatePostSchema.infer

export const UpdatePostSchema = type({ 'title?': 'string' }).and(
  type('object').narrow(
    (data, ctx) =>
      (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
  ),
)

export type UpdatePostSchema = typeof UpdatePostSchema.infer

export const UserSchema = type({ 'login?': 'string' }).and(
  type('object').narrow(
    (data, ctx) =>
      (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
  ),
)

export type UserSchema = typeof UserSchema.infer

export const User2Schema = type({ id: 'string' })

export type User2Schema = typeof User2Schema.infer

export const ErrorSchema = type({ message: 'string' })

export type ErrorSchema = typeof ErrorSchema.infer

export const LikesSchema = type({ count: 'number.integer >= 0' })

export type LikesSchema = typeof LikesSchema.infer

export const CountSchema = type('number.integer >= 1')

export type CountSchema = typeof CountSchema.infer

export const FlagSchema = type('boolean')

export type FlagSchema = typeof FlagSchema.infer

export const RevisionSchema = type(CreatePostSchema).and(type({ reason: 'string' }))

export type RevisionSchema = typeof RevisionSchema.infer

export const BadRequestResponse = {
  description: 'Bad request',
  content: { 'application/json': { schema: ErrorSchema } },
}

export const PostFoundResponse = {
  description: 'The post',
  content: { 'application/json': { schema: PostSchema } },
}

export const LimitParamsSchema = type('string')
  .pipe((data, ctx) => {
    const value = /^-?(?:0|[1-9]\d*)$/.test(data) ? globalThis.Number(data) : globalThis.Number.NaN
    return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
  })
  .to('number.integer >= 1 & number.integer <= 100')

export type LimitParamsSchema = typeof LimitParamsSchema.infer

export const XTotalCountHeaderSchema = type('number.integer')

export type XTotalCountHeaderSchema = typeof XTotalCountHeaderSchema.infer

export const DraftExample = { value: { id: 1, title: 'Hello', status: 'draft' } }

export const CreatePostRequestBody = {
  required: true,
  content: { 'application/json': { schema: CreatePostSchema } },
}

export const BearerSecurityScheme = { type: 'http', scheme: 'bearer' }

export const GetPostLink = { operationId: 'getPost', parameters: { postId: '$response.body#/id' } }

export const OnPublishCallback = {
  '{$request.body#/url}': {
    post: {
      requestBody: { content: { 'application/json': { schema: PostSchema } } },
      responses: { '200': { description: 'OK' } },
    },
  },
}

export const PingPathItem = { get: { responses: { '200': { description: 'pong' } } } }

export const PostPathItem = {
  get: {
    operationId: 'getPost',
    responses: {
      '200': { $ref: '#/components/responses/PostFound' },
      '404': {
        description: 'No such post',
        content: { 'application/json': { schema: ErrorSchema } },
      },
    },
  },
}

export const PostJsonMediaTypeSchema = PostSchema

export type PostJsonMediaTypeSchema = typeof PostJsonMediaTypeSchema.infer

import { type, scope } from 'arktype'

export const PostStatusSchema = type("'draft' | 'published'")

export type PostStatus = typeof PostStatusSchema.infer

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

export type Post = typeof PostSchema.infer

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

export type Author = typeof AuthorSchema.infer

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

export type Node = typeof NodeSchema.infer

export const CreatePostSchema = type({ title: 'string' })

export type CreatePost = typeof CreatePostSchema.infer

export const UpdatePostSchema = type({ 'title?': 'string' }).and(
  type('object').narrow(
    (data, ctx) =>
      (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
  ),
)

export type UpdatePost = typeof UpdatePostSchema.infer

export const UserSchema = type({ 'login?': 'string' }).and(
  type('object').narrow(
    (data, ctx) =>
      (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
  ),
)

export type User = typeof UserSchema.infer

export const User2Schema = type({ id: 'string' })

export type User2 = typeof User2Schema.infer

export const ErrorSchema = type({ message: 'string' })

export type ErrorType = typeof ErrorSchema.infer

export const LikesSchema = type({ count: 'number.integer >= 0' })

export type Likes = typeof LikesSchema.infer

export const CountSchema = type('number.integer >= 1')

export type Count = typeof CountSchema.infer

export const FlagSchema = type('boolean')

export type Flag = typeof FlagSchema.infer

export const RevisionSchema = type(CreatePostSchema).and(type({ reason: 'string' }))

export type Revision = typeof RevisionSchema.infer

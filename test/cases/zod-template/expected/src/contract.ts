import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const PostStatusSchema = z.enum(['draft', 'published'])

export type PostStatus = z.infer<typeof PostStatusSchema>

export type Post = {
  id: number
  title: string
  status: z.infer<typeof PostStatusSchema>
  replies?: Post[]
  author?: z.infer<typeof AuthorSchema>
}

export const PostSchema: z.ZodType<Post> = z.object({
  id: z.int().min(1),
  title: z.string().min(1),
  status: PostStatusSchema,
  replies: z.array(z.lazy(() => PostSchema)).exactOptional(),
  author: z.lazy(() => AuthorSchema).exactOptional(),
})

export type Author = { name?: string; posts?: z.infer<typeof PostSchema>[] }

export const AuthorSchema: z.ZodType<Author> = z.object({
  name: z.string().exactOptional(),
  posts: z.array(z.lazy(() => PostSchema)).exactOptional(),
})

export type Node = { children?: Node[] }

export const NodeSchema: z.ZodType<Node> = z.object({
  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),
})

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePost = z.infer<typeof CreatePostSchema>

export const UpdatePostSchema = z.object({ title: z.string().exactOptional() })

export type UpdatePost = z.infer<typeof UpdatePostSchema>

export const UserSchema = z.object({ login: z.string().exactOptional() })

export type User = z.infer<typeof UserSchema>

export const User2Schema = z.object({ id: z.string() })

export type User2 = z.infer<typeof User2Schema>

export const ErrorSchema = z.object({ message: z.string() })

export type ErrorType = z.infer<typeof ErrorSchema>

export const LikesSchema = z.object({ count: z.int().min(0) })

export type Likes = z.infer<typeof LikesSchema>

export const CountSchema = z.int().min(1)

export type Count = z.infer<typeof CountSchema>

export const FlagSchema = z.boolean()

export type Flag = z.infer<typeof FlagSchema>

export const RevisionSchema = z.intersection(CreatePostSchema, z.object({ reason: z.string() }))

export type Revision = z.infer<typeof RevisionSchema>

export const contract = {
  getPosts: oc
    .meta(
      openapi({ method: 'GET', path: '/posts', operationId: 'listPosts', summary: 'List posts' }),
    )
    .input(
      z.object({
        limit: z
          .preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1).max(100),
          )
          .exactOptional(),
        status: PostStatusSchema.exactOptional(),
      }),
    )
    .output(z.array(PostSchema)),
  postPosts: oc
    .meta(openapi({ method: 'POST', path: '/posts', successStatus: 201 }))
    .input(CreatePostSchema)
    .output(PostSchema)
    .errors({ BAD_REQUEST: { message: 'Bad request', data: ErrorSchema } }),
  getPostsPostId: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/posts/{postId}',
        operationId: 'getPost',
        successDescription: 'The post',
      }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(PostSchema)
    .errors({ NOT_FOUND: { message: 'No such post', data: ErrorSchema } }),
  headPostsPostId: oc
    .meta(
      openapi({ method: 'HEAD', path: '/posts/{postId}', successDescription: 'The post exists' }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    ),
  putPostsPostId: oc
    .meta(openapi({ method: 'PUT', path: '/posts/{postId}', successDescription: 'Updated' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
        title: z.string().exactOptional(),
      }),
    )
    .output(PostSchema)
    .errors({ CONFLICT: { message: 'Edited since', data: z.object({ title: z.string() }) } }),
  deletePostsPostId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/posts/{postId}',
        successStatus: 204,
        inputStructure: 'detailed',
      }),
    )
    .input(
      z.object({
        params: z.object({
          postId: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        query: z.object({ cascade: z.stringbool().exactOptional() }).exactOptional(),
      }),
    ),
  patchPostsPostId: oc
    .meta(
      openapi({
        method: 'PATCH',
        path: '/posts/{postId}',
        successDescription: 'Patched',
        inputStructure: 'detailed',
      }),
    )
    .input(
      z.object({
        params: z.object({
          postId: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        body: z
          .looseObject({
            title: z.string().min(1).exactOptional(),
            status: PostStatusSchema.exactOptional(),
          })
          .check((ctx) => {
            const val = ctx.value
            if (!(globalThis.Object.keys(val).length >= 1)) {
              ctx.issues.push({
                code: 'too_small',
                origin: 'object',
                minimum: 1,
                inclusive: true,
                input: val,
                continue: true,
              })
            }
          }),
      }),
    )
    .output(PostSchema),
  putPostsPostIdRatings: oc
    .meta(openapi({ method: 'PUT', path: '/posts/{postId}/ratings', inputStructure: 'detailed' }))
    .input(
      z.object({
        params: z.object({
          postId: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        query: z.object({ replace: z.stringbool().exactOptional() }).exactOptional(),
        body: z.array(z.int().min(1)),
      }),
    )
    .output(z.array(z.int())),
  postPostsPostIdLikes: oc
    .meta(openapi({ method: 'POST', path: '/posts/{postId}/likes', outputStructure: 'detailed' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(
      z.union([
        z.object({
          status: z.literal(200).meta({ description: 'Already liked' }),
          body: LikesSchema,
        }),
        z.object({
          status: z.literal(201).meta({ description: 'Liked' }),
          headers: z.object({ location: z.string() }),
          body: LikesSchema,
        }),
      ]),
    ),
  postPostsPostIdPins: oc
    .meta(
      openapi({
        method: 'POST',
        path: '/posts/{postId}/pins',
        successStatus: 204,
        successDescription: 'Pinned',
        inputStructure: 'detailed',
      }),
    )
    .input(
      z.object({
        params: z.object({
          postId: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        body: z.object({ note: z.string() }).optional(),
      }),
    ),
  postPostsPostIdAttachments: oc
    .meta(
      openapi({
        method: 'POST',
        path: '/posts/{postId}/attachments',
        successStatus: 201,
        successDescription: 'Attached',
      }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
        file: z.file(),
        caption: z.string().exactOptional(),
      }),
    )
    .output(
      z.object({ name: z.string(), size: z.int().min(0), caption: z.string().exactOptional() }),
    ),
  postPostsPostIdEvents: oc
    .meta(
      openapi({
        method: 'POST',
        path: '/posts/{postId}/events',
        successDescription: 'Recorded',
        inputStructure: 'detailed',
      }),
    )
    .input(
      z.object({
        params: z.object({
          postId: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        body: z
          .looseObject({ note: z.string().nullable().exactOptional() })
          .refine((val) => ['payload'].every((key) => globalThis.Object.hasOwn(val, key))),
      }),
    )
    .output(
      z.object({ postId: z.int(), payload: z.any(), note: z.string().nullable().exactOptional() }),
    ),
  getPostsPostIdComments: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/posts/{postId}/comments',
        inputStructure: 'detailed',
        outputStructure: 'detailed',
      }),
    )
    .input(
      z.object({
        params: z.object({
          postId: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        query: z.object({
          count: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        headers: z
          .object({
            'x-depth': z
              .preprocess(
                (val) =>
                  typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                    ? globalThis.Number(val)
                    : val,
                z.number().int().min(1).max(5),
              )
              .exactOptional(),
          })
          .exactOptional(),
      }),
    )
    .output(
      z.object({
        status: z.literal(200).meta({ description: 'As many comments as asked for' }),
        headers: z.object({
          'x-rate-limit': z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        body: z.object({
          postId: CountSchema,
          count: CountSchema,
          depth: CountSchema.exactOptional(),
        }),
      }),
    ),
  postPostsPostIdRevisions: oc
    .meta(
      openapi({
        method: 'POST',
        path: '/posts/{postId}/revisions',
        successDescription: 'Revised',
        inputStructure: 'detailed',
      }),
    )
    .input(
      z.object({
        params: z.object({
          postId: z.preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1),
          ),
        }),
        body: RevisionSchema,
      }),
    )
    .output(z.object({ postId: z.int(), title: z.string(), reason: z.string() })),
  getUsersId: oc
    .meta(openapi({ method: 'GET', path: '/users/{id}' }))
    .input(z.object({ id: z.string() }))
    .output(User2Schema)
    .errors({ NOT_FOUND: { message: 'No such user' } }),
  getMe: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/me',
        successDescription: 'The caller',
        inputStructure: 'detailed',
      }),
    )
    .input(z.object({ headers: z.object({ 'x-user-id': z.string() }) }))
    .output(
      z.object({
        user: User2Schema,
        profile: z
          .intersection(
            UserSchema,
            z.any().check((ctx) => {
              const val = ctx.value
              if (typeof val !== 'object' || val === null || globalThis.Array.isArray(val)) return
              const result = z
                .looseObject({})
                .refine((val) => ['login'].every((key) => globalThis.Object.hasOwn(val, key)))
                .safeParse(val)
              if (!result.success) {
                for (const issue of result.error.issues) {
                  ctx.issues.push({ ...issue, input: ctx.value, continue: true })
                }
              }
            }) as z.ZodType<unknown>,
          )
          .exactOptional(),
      }),
    ),
  postSubscriptions: oc
    .meta(
      openapi({
        method: 'POST',
        path: '/subscriptions',
        successStatus: 201,
        successDescription: 'Subscribed',
      }),
    )
    .input(z.object({ email: z.string(), weekly: z.stringbool().exactOptional() }))
    .output(z.object({ email: z.string(), weekly: z.boolean() }))
    .errors({ SERVICE_UNAVAILABLE: { message: 'Mail is down' } }),
  getSearch: oc
    .meta(
      openapi({ method: 'GET', path: '/search', successStatus: 204, successDescription: 'Found' }),
    )
    .input(
      z.object({
        filter: z.preprocess(
          (val) => {
            if (typeof val !== 'string') return val
            try {
              return globalThis.JSON.parse(val)
            } catch {
              return val
            }
          },
          z.object({ title: z.string() }),
        ),
      }),
    ),
  getTree: oc.meta(openapi({ method: 'GET', path: '/tree' })).output(NodeSchema),
  postPostPublished: oc
    .meta(openapi({ method: 'POST', path: '/postPublished' }))
    .input(PostSchema.optional()),
} as const

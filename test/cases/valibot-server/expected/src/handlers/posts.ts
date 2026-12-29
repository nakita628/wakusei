import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
import {
  CountSchema,
  CreatePostSchema,
  ErrorSchema,
  LikesSchema,
  PostSchema,
  PostStatusSchema,
  RevisionSchema,
} from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts', summary: 'List posts' }))
  .input(
    v.object({
      limit: v.optional(
        v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1, maximum: 100 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
          v.maxValue(100),
        ),
      ),
      status: v.optional(PostStatusSchema),
    }),
  )
  .output(v.array(PostSchema))
  .handler(async ({ input }) => {
    return [{ id: input.limit ?? 1, title: 'post', status: input.status ?? 'draft' }]
  })

export const postPosts = os
  .meta(openapi({ method: 'POST', path: '/posts', successStatus: 201 }))
  .input(CreatePostSchema)
  .output(PostSchema)
  .errors({ BAD_REQUEST: { message: 'Bad request', data: ErrorSchema } })
  .handler(async ({ input }) => {
    return { id: 1, title: input.title, status: 'draft' }
  })

export const getPostsPostId = os
  .meta(
    openapi({
      method: 'GET',
      path: '/posts/{postId}',
      operationId: 'getPost',
      successDescription: 'The post',
    }),
  )
  .input(
    v.object({
      postId: v.pipe(
        v.string(),
        v.regex(/^-?(?:0|[1-9]\d*)$/),
        v.metadata({ type: 'integer', minimum: 1 }),
        v.transform((input) => globalThis.Number(input)),
        v.number(),
        v.safeInteger(),
        v.minValue(1),
      ),
    }),
  )
  .output(PostSchema)
  .errors({ NOT_FOUND: { message: 'No such post', data: ErrorSchema } })
  .handler(async ({ input, errors }) => {
    if (input.postId > 100) throw errors.NOT_FOUND({ data: { message: `No post ${input.postId}` } })
    return {
      id: input.postId,
      title: 'post',
      status: 'published',
      replies: [{ id: input.postId + 1, title: 'reply', status: 'draft' }],
      author: { name: 'author', posts: [] },
    }
  })

export const headPostsPostId = os
  .meta(openapi({ method: 'HEAD', path: '/posts/{postId}', successDescription: 'The post exists' }))
  .input(
    v.object({
      postId: v.pipe(
        v.string(),
        v.regex(/^-?(?:0|[1-9]\d*)$/),
        v.metadata({ type: 'integer', minimum: 1 }),
        v.transform((input) => globalThis.Number(input)),
        v.number(),
        v.safeInteger(),
        v.minValue(1),
      ),
    }),
  )
  .handler(async ({ input }) => {})

export const putPostsPostId = os
  .meta(openapi({ method: 'PUT', path: '/posts/{postId}', successDescription: 'Updated' }))
  .input(
    v.object({
      postId: v.pipe(
        v.string(),
        v.regex(/^-?(?:0|[1-9]\d*)$/),
        v.metadata({ type: 'integer', minimum: 1 }),
        v.transform((input) => globalThis.Number(input)),
        v.number(),
        v.safeInteger(),
        v.minValue(1),
      ),
      title: v.optional(v.string()),
    }),
  )
  .output(PostSchema)
  .errors({ CONFLICT: { message: 'Edited since', data: v.object({ title: v.string() }) } })
  .handler(async ({ input }) => {
    return { id: input.postId, title: input.title ?? 'untitled', status: 'draft' }
  })

export const deletePostsPostId = os
  .meta(
    openapi({
      method: 'DELETE',
      path: '/posts/{postId}',
      successStatus: 204,
      inputStructure: 'detailed',
    }),
  )
  .input(
    v.object({
      params: v.object({
        postId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      query: v.optional(
        v.object({
          cascade: v.optional(
            v.pipe(
              v.string(),
              v.metadata({ type: 'boolean' }),
              v.pipe(
                v.string(),
                v.regex(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i),
                v.transform((input) => /^(?:true|1|yes|on|y|enabled)$/i.test(input)),
              ),
            ),
          ),
        }),
      ),
    }),
  )
  .handler(async ({ input }) => {
    return undefined
  })

export const patchPostsPostId = os
  .meta(
    openapi({
      method: 'PATCH',
      path: '/posts/{postId}',
      successDescription: 'Patched',
      inputStructure: 'detailed',
    }),
  )
  .input(
    v.object({
      params: v.object({
        postId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      body: v.pipe(
        v.looseObject({
          title: v.exactOptional(v.pipe(v.string(), v.minCodePoints(1))),
          status: v.exactOptional(PostStatusSchema),
        }),
        v.check((input) => globalThis.Object.keys(input).length >= 1),
      ),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {
    return {
      id: input.params.postId,
      title: input.body.title ?? 'untitled',
      status: input.body.status ?? 'draft',
    }
  })

export const putPostsPostIdRatings = os
  .meta(openapi({ method: 'PUT', path: '/posts/{postId}/ratings', inputStructure: 'detailed' }))
  .input(
    v.object({
      params: v.object({
        postId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      query: v.optional(
        v.object({
          replace: v.optional(
            v.pipe(
              v.string(),
              v.metadata({ type: 'boolean' }),
              v.pipe(
                v.string(),
                v.regex(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i),
                v.transform((input) => /^(?:true|1|yes|on|y|enabled)$/i.test(input)),
              ),
            ),
          ),
        }),
      ),
      body: v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
    }),
  )
  .output(v.array(v.pipe(v.number(), v.integer())))
  .handler(async ({ input }) =>
    input.query?.replace === true ? input.body : [input.params.postId, ...input.body],
  )

export const postPostsPostIdLikes = os
  .meta(openapi({ method: 'POST', path: '/posts/{postId}/likes', outputStructure: 'detailed' }))
  .input(
    v.object({
      postId: v.pipe(
        v.string(),
        v.regex(/^-?(?:0|[1-9]\d*)$/),
        v.metadata({ type: 'integer', minimum: 1 }),
        v.transform((input) => globalThis.Number(input)),
        v.number(),
        v.safeInteger(),
        v.minValue(1),
      ),
    }),
  )
  .output(
    v.union([
      v.object({
        status: v.pipe(v.literal(200), v.description('Already liked')),
        body: LikesSchema,
      }),
      v.object({
        status: v.pipe(v.literal(201), v.description('Liked')),
        headers: v.object({ location: v.string() }),
        body: LikesSchema,
      }),
    ]),
  )
  .handler(async ({ input }) => {
    return {
      status: 201,
      headers: { location: `/posts/${input.postId}/likes` },
      body: { count: 1 },
    }
  })

export const postPostsPostIdPins = os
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
    v.object({
      params: v.object({
        postId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      body: v.optional(v.object({ note: v.string() })),
    }),
  )
  .handler(async ({ input }) => {})

export const postPostsPostIdAttachments = os
  .meta(
    openapi({
      method: 'POST',
      path: '/posts/{postId}/attachments',
      successStatus: 201,
      successDescription: 'Attached',
    }),
  )
  .input(
    v.object({
      postId: v.pipe(
        v.string(),
        v.regex(/^-?(?:0|[1-9]\d*)$/),
        v.metadata({ type: 'integer', minimum: 1 }),
        v.transform((input) => globalThis.Number(input)),
        v.number(),
        v.safeInteger(),
        v.minValue(1),
      ),
      file: v.file(),
      caption: v.optional(v.string()),
    }),
  )
  .output(
    v.object({
      name: v.string(),
      size: v.pipe(v.number(), v.integer(), v.minValue(0)),
      caption: v.exactOptional(v.string()),
    }),
  )
  .handler(async ({ input }) => {
    return {
      name: input.file.name,
      size: input.file.size,
      ...(input.caption === undefined ? {} : { caption: input.caption }),
    }
  })

export const postPostsPostIdEvents = os
  .meta(
    openapi({
      method: 'POST',
      path: '/posts/{postId}/events',
      successDescription: 'Recorded',
      inputStructure: 'detailed',
    }),
  )
  .input(
    v.object({
      params: v.object({
        postId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      body: v.pipe(
        v.looseObject({ note: v.exactOptional(v.nullable(v.string())) }),
        v.check((input) => ['payload'].every((key) => globalThis.Object.hasOwn(input, key))),
      ),
    }),
  )
  .output(
    v.object({
      postId: v.pipe(v.number(), v.integer()),
      payload: v.any(),
      note: v.exactOptional(v.nullable(v.string())),
    }),
  )
  .handler(async ({ input }) => {
    return {
      postId: input.params.postId,
      payload: input.body.payload,
      ...(input.body.note === undefined ? {} : { note: input.body.note }),
    }
  })

export const getPostsPostIdComments = os
  .meta(
    openapi({
      method: 'GET',
      path: '/posts/{postId}/comments',
      inputStructure: 'detailed',
      outputStructure: 'detailed',
    }),
  )
  .input(
    v.object({
      params: v.object({
        postId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      query: v.object({
        count: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      headers: v.optional(
        v.object({
          'x-depth': v.optional(
            v.pipe(
              v.string(),
              v.regex(/^-?(?:0|[1-9]\d*)$/),
              v.metadata({ type: 'integer', minimum: 1, maximum: 5 }),
              v.transform((input) => globalThis.Number(input)),
              v.number(),
              v.safeInteger(),
              v.minValue(1),
              v.maxValue(5),
            ),
          ),
        }),
      ),
    }),
  )
  .output(
    v.object({
      status: v.pipe(v.literal(200), v.description('As many comments as asked for')),
      headers: v.object({
        'x-rate-limit': v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      body: v.object({
        postId: CountSchema,
        count: CountSchema,
        depth: v.exactOptional(CountSchema),
      }),
    }),
  )
  .handler(async ({ input }) => {
    const depth = input.headers?.['x-depth']
    return {
      status: 200,
      headers: { 'x-rate-limit': '60' },
      body: {
        postId: input.params.postId,
        count: input.query.count,
        ...(depth === undefined ? {} : { depth }),
      },
    }
  })

export const postPostsPostIdRevisions = os
  .meta(
    openapi({
      method: 'POST',
      path: '/posts/{postId}/revisions',
      successDescription: 'Revised',
      inputStructure: 'detailed',
    }),
  )
  .input(
    v.object({
      params: v.object({
        postId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({ type: 'integer', minimum: 1 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
        ),
      }),
      body: RevisionSchema,
    }),
  )
  .output(
    v.object({ postId: v.pipe(v.number(), v.integer()), title: v.string(), reason: v.string() }),
  )
  .handler(async ({ input }) => {
    return { postId: input.params.postId, title: input.body.title, reason: input.body.reason }
  })

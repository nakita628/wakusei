import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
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
  .output(z.array(PostSchema))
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
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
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
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .handler(async ({ input }) => {})

export const putPostsPostId = os
  .meta(openapi({ method: 'PUT', path: '/posts/{postId}', successDescription: 'Updated' }))
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
      title: z.string().exactOptional(),
    }),
  )
  .output(PostSchema)
  .errors({ CONFLICT: { message: 'Edited since', data: z.object({ title: z.string() }) } })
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
  .output(z.array(z.int()))
  .handler(async ({ input }) =>
    input.query?.replace === true ? input.body : [input.params.postId, ...input.body],
  )

export const postPostsPostIdLikes = os
  .meta(openapi({ method: 'POST', path: '/posts/{postId}/likes', outputStructure: 'detailed' }))
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val) ? globalThis.Number(val) : val,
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
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
      file: z.file(),
      caption: z.string().exactOptional(),
    }),
  )
  .output(z.object({ name: z.string(), size: z.int().min(0), caption: z.string().exactOptional() }))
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
  .output(z.object({ postId: z.int(), title: z.string(), reason: z.string() }))
  .handler(async ({ input }) => {
    return { postId: input.params.postId, title: input.body.title, reason: input.body.reason }
  })

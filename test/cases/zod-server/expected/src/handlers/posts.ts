import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { CreatePostSchema, PostSchema, PostStatusSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', summary: 'List posts' }))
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
  .handler(async ({ input }) => {
    return { id: 1, title: input.title, status: 'draft' }
  })

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', successDescription: 'The post' }))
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
  .handler(async ({ input }) => {
    return {
      id: input.postId,
      title: 'post',
      status: 'published',
      replies: [{ id: input.postId + 1, title: 'reply', status: 'draft' }],
      author: { name: 'author', posts: [] },
    }
  })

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
  .handler(async ({ input }) => {
    return { id: input.postId, title: input.title ?? 'untitled', status: 'draft' }
  })

export const deletePostsPostId = os
  .meta(openapi({ method: 'DELETE', path: '/posts/{postId}', successStatus: 204 }))
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .handler(async ({ input }) => {
    return undefined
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

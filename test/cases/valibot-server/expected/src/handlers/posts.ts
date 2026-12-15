import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
import { CreatePostSchema, PostSchema, PostStatusSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', summary: 'List posts' }))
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
  .handler(async ({ input }) => {
    return { id: 1, title: input.title, status: 'draft' }
  })

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', successDescription: 'The post' }))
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
  .handler(async ({ input }) => {
    return { id: input.postId, title: input.title ?? 'untitled', status: 'draft' }
  })

export const deletePostsPostId = os
  .meta(openapi({ method: 'DELETE', path: '/posts/{postId}', successStatus: 204 }))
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
  .handler(async ({ input }) => {
    return undefined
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

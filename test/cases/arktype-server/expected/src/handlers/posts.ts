import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'
import { CreatePostSchema, PostSchema, PostStatusSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', summary: 'List posts' }))
  .input(
    type({
      'limit?': type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1 & number.integer <= 100'),
      'status?': PostStatusSchema,
    }),
  )
  .output(type(PostSchema).array())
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
    type({
      postId: type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1'),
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
    type({
      postId: type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1'),
      'title?': type('string'),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {
    return { id: input.postId, title: input.title ?? 'untitled', status: 'draft' }
  })

export const deletePostsPostId = os
  .meta(openapi({ method: 'DELETE', path: '/posts/{postId}', successStatus: 204 }))
  .input(
    type({
      postId: type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1'),
    }),
  )
  .handler(async ({ input }) => {
    return undefined
  })

export const putPostsPostIdRatings = os
  .meta(openapi({ method: 'PUT', path: '/posts/{postId}/ratings', inputStructure: 'detailed' }))
  .input(
    type({
      params: type({
        postId: type('string')
          .pipe((data, ctx) => {
            const value = /^-?(?:0|[1-9]\d*)$/.test(data)
              ? globalThis.Number(data)
              : globalThis.Number.NaN
            return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
          })
          .to('number.integer >= 1'),
      }),
      'query?': type({
        'replace?': type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe((data) =>
          /^(?:true|1|yes|on|y|enabled)$/i.test(data),
        ),
      }),
      body: type('number.integer >= 1[]'),
    }),
  )
  .output(type('number.integer[]'))
  .handler(async ({ input }) =>
    input.query?.replace === true ? input.body : [input.params.postId, ...input.body],
  )

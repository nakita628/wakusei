import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'
import { CreatePostSchema, NodeSchema, PostSchema, PostStatusSchema, User2Schema } from './api'

export const contract = {
  getPosts: oc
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
    .output(type(PostSchema).array()),
  postPosts: oc
    .meta(openapi({ method: 'POST', path: '/posts', successStatus: 201 }))
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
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
    .output(PostSchema),
  putPostsPostId: oc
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
    .output(PostSchema),
  deletePostsPostId: oc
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
    ),
  putPostsPostIdRatings: oc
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
          'replace?': type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe(
            (data) => /^(?:true|1|yes|on|y|enabled)$/i.test(data),
          ),
        }),
        body: type('number.integer >= 1[]'),
      }),
    )
    .output(type('number.integer[]')),
  getUsersId: oc
    .meta(openapi({ method: 'GET', path: '/users/{id}' }))
    .input(type({ id: type('string') }))
    .output(User2Schema),
  getTree: oc.meta(openapi({ method: 'GET', path: '/tree' })).output(NodeSchema),
  postPostPublished: oc.meta(openapi({ method: 'POST', path: '/postPublished' })).input(PostSchema),
} as const

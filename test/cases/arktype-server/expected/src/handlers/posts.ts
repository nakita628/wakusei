import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'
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
  .handler(async ({ input }) => {})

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
  .errors({ CONFLICT: { message: 'Edited since', data: type({ title: 'string' }) } })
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
        'cascade?': type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe((data) =>
          /^(?:true|1|yes|on|y|enabled)$/i.test(data),
        ),
      }),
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
      body: type({
        'title?': type('string').narrow(
          (data, ctx) =>
            globalThis.Array.from(data).length >= 1 ||
            ctx.reject({
              code: 'minLength',
              rule: 1,
              actual: globalThis.String(globalThis.Array.from(data).length),
            }),
        ),
        'status?': PostStatusSchema,
      })
        .narrow((data) => globalThis.Object.keys(data).length >= 1)
        .and(
          type('object').narrow(
            (data, ctx) =>
              (!globalThis.Array.isArray(data) && typeof data !== 'function') ||
              ctx.mustBe('an object'),
          ),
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

export const postPostsPostIdLikes = os
  .meta(openapi({ method: 'POST', path: '/posts/{postId}/likes', outputStructure: 'detailed' }))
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
  .output(
    type({ status: type('200').describe('Already liked'), body: LikesSchema }).or(
      type({
        status: type('201').describe('Liked'),
        headers: type({ location: type('string') }),
        body: LikesSchema,
      }),
    ),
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
      'body?': type({ note: 'string' }).or('undefined'),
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
    type({
      postId: type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1'),
      file: type('File'),
      'caption?': type('string'),
    }),
  )
  .output(type({ name: 'string', size: 'number.integer >= 0', 'caption?': 'string' }))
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
      body: type({ 'note?': 'string | null', payload: 'unknown' }),
    }),
  )
  .output(type({ postId: 'number.integer', payload: 'unknown', 'note?': 'string | null' }))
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
      query: type({
        count: type('string')
          .pipe((data, ctx) => {
            const value = /^-?(?:0|[1-9]\d*)$/.test(data)
              ? globalThis.Number(data)
              : globalThis.Number.NaN
            return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
          })
          .to('number.integer >= 1'),
      }),
      'headers?': type({
        'x-depth?': type('string')
          .pipe((data, ctx) => {
            const value = /^-?(?:0|[1-9]\d*)$/.test(data)
              ? globalThis.Number(data)
              : globalThis.Number.NaN
            return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
          })
          .to('number.integer >= 1 & number.integer <= 5'),
      }),
    }),
  )
  .output(
    type({
      status: type('200').describe('As many comments as asked for'),
      headers: type({
        'x-rate-limit': type('string')
          .pipe((data, ctx) => {
            const value = /^-?(?:0|[1-9]\d*)$/.test(data)
              ? globalThis.Number(data)
              : globalThis.Number.NaN
            return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
          })
          .to('number.integer >= 1'),
      }),
      body: type({ postId: CountSchema, count: CountSchema, 'depth?': CountSchema }),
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
      body: RevisionSchema,
    }),
  )
  .output(type({ postId: 'number.integer', title: 'string', reason: 'string' }))
  .handler(async ({ input }) => {
    return { postId: input.params.postId, title: input.body.title, reason: input.body.reason }
  })

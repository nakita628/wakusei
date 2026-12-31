import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'
import {
  CountSchema,
  CreatePostSchema,
  ErrorSchema,
  LikesSchema,
  NodeSchema,
  PostSchema,
  PostStatusSchema,
  RevisionSchema,
  User2Schema,
  UserSchema,
} from './api'

export const contract = {
  getPosts: oc
    .meta(
      openapi({ method: 'GET', path: '/posts', operationId: 'listPosts', summary: 'List posts' }),
    )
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
    .errors({ NOT_FOUND: { message: 'No such post', data: ErrorSchema } }),
  headPostsPostId: oc
    .meta(
      openapi({ method: 'HEAD', path: '/posts/{postId}', successDescription: 'The post exists' }),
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
    ),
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
    .output(PostSchema)
    .errors({ CONFLICT: { message: 'Edited since', data: type({ title: 'string' }) } }),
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
          'cascade?': type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe(
            (data) => /^(?:true|1|yes|on|y|enabled)$/i.test(data),
          ),
        }),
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
    .output(PostSchema),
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
  postPostsPostIdLikes: oc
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
    .output(type({ name: 'string', size: 'number.integer >= 0', 'caption?': 'string' })),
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
    .output(type({ postId: 'number.integer', payload: 'unknown', 'note?': 'string | null' })),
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
    .output(type({ postId: 'number.integer', title: 'string', reason: 'string' })),
  getUsersId: oc
    .meta(openapi({ method: 'GET', path: '/users/{id}' }))
    .input(type({ id: type('string') }))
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
    .input(type({ headers: type({ 'x-user-id': type('string') }) }))
    .output(
      type({
        user: User2Schema,
        'profile?': type(UserSchema).and(
          type('unknown').narrow(
            (data) =>
              typeof data !== 'object' ||
              data === null ||
              globalThis.Array.isArray(data) ||
              type({ login: 'unknown' }).allows(data),
          ),
        ),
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
    .input(
      type({
        email: 'string',
        'weekly?': type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe((data) =>
          /^(?:true|1|yes|on|y|enabled)$/i.test(data),
        ),
      }),
    )
    .output(type({ email: 'string', weekly: 'boolean' }))
    .errors({ SERVICE_UNAVAILABLE: { message: 'Mail is down' } }),
  getSearch: oc
    .meta(
      openapi({ method: 'GET', path: '/search', successStatus: 204, successDescription: 'Found' }),
    )
    .input(
      type({
        filter: type('unknown').pipe(
          (data) => {
            if (typeof data !== 'string') return data
            try {
              return globalThis.JSON.parse(data)
            } catch {
              return data
            }
          },
          type({ title: 'string' }),
        ),
      }),
    ),
  getTree: oc.meta(openapi({ method: 'GET', path: '/tree' })).output(NodeSchema),
  postPostPublished: oc
    .meta(openapi({ method: 'POST', path: '/postPublished' }))
    .input(PostSchema.or('undefined')),
} as const

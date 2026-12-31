import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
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
} from './schemas'

export const contract = {
  getPosts: oc
    .meta(
      openapi({ method: 'GET', path: '/posts', operationId: 'listPosts', summary: 'List posts' }),
    )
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
    .output(v.array(PostSchema)),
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
    .errors({ NOT_FOUND: { message: 'No such post', data: ErrorSchema } }),
  headPostsPostId: oc
    .meta(
      openapi({ method: 'HEAD', path: '/posts/{postId}', successDescription: 'The post exists' }),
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
    ),
  putPostsPostId: oc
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
    .errors({ CONFLICT: { message: 'Edited since', data: v.object({ title: v.string() }) } }),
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
    .output(PostSchema),
  putPostsPostIdRatings: oc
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
    .output(v.array(v.pipe(v.number(), v.integer()))),
  postPostsPostIdLikes: oc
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
    ),
  getUsersId: oc
    .meta(openapi({ method: 'GET', path: '/users/{id}' }))
    .input(v.object({ id: v.string() }))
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
    .input(v.object({ headers: v.object({ 'x-user-id': v.string() }) }))
    .output(
      v.object({
        user: User2Schema,
        profile: v.exactOptional(
          v.intersect([
            UserSchema,
            v.pipe(
              v.unknown(),
              v.check(
                (input) =>
                  typeof input !== 'object' ||
                  input === null ||
                  globalThis.Array.isArray(input) ||
                  v.safeParse(
                    v.pipe(
                      v.looseObject({}),
                      v.check((input) =>
                        ['login'].every((key) => globalThis.Object.hasOwn(input, key)),
                      ),
                    ),
                    input,
                  ).success,
              ),
            ),
          ]),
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
      v.object({
        email: v.string(),
        weekly: v.exactOptional(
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
    )
    .output(v.object({ email: v.string(), weekly: v.boolean() }))
    .errors({ SERVICE_UNAVAILABLE: { message: 'Mail is down' } }),
  getSearch: oc
    .meta(
      openapi({ method: 'GET', path: '/search', successStatus: 204, successDescription: 'Found' }),
    )
    .input(
      v.object({
        filter: v.pipe(
          v.unknown(),
          v.metadata({
            type: 'object',
            required: ['title'],
            properties: { title: { type: 'string' } },
          }),
          v.transform((input) => {
            if (typeof input !== 'string') return input
            try {
              return globalThis.JSON.parse(input)
            } catch {
              return input
            }
          }),
          v.object({ title: v.string() }),
        ),
      }),
    ),
  getTree: oc.meta(openapi({ method: 'GET', path: '/tree' })).output(NodeSchema),
  postPostPublished: oc
    .meta(openapi({ method: 'POST', path: '/postPublished' }))
    .input(v.optional(PostSchema)),
} as const

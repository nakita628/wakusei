import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
import { CreatePostSchema, NodeSchema, PostSchema, PostStatusSchema, User2Schema } from './schemas'

export const contract = {
  getPosts: oc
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
    .output(v.array(PostSchema)),
  postPosts: oc
    .meta(openapi({ method: 'POST', path: '/posts', successStatus: 201 }))
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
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
    .output(PostSchema),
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
    .output(PostSchema),
  deletePostsPostId: oc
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
    ),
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
  getUsersId: oc
    .meta(openapi({ method: 'GET', path: '/users/{id}' }))
    .input(v.object({ id: v.string() }))
    .output(User2Schema),
  getTree: oc.meta(openapi({ method: 'GET', path: '/tree' })).output(NodeSchema),
  postPostPublished: oc.meta(openapi({ method: 'POST', path: '/postPublished' })).input(PostSchema),
} as const

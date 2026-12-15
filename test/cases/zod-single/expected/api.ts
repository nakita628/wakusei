import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const PostStatusSchema = z.enum(['draft', 'published'])

export type PostStatusSchema = z.infer<typeof PostStatusSchema>

type PostType = {
  id: number
  title: string
  status: z.infer<typeof PostStatusSchema>
  replies?: PostType[]
  author?: z.infer<typeof AuthorSchema>
}

export const PostSchema: z.ZodType<PostType> = z.object({
  id: z.int().min(1),
  title: z.string().min(1),
  status: PostStatusSchema,
  replies: z.array(z.lazy(() => PostSchema)).exactOptional(),
  author: z.lazy(() => AuthorSchema).exactOptional(),
})

export type PostSchema = z.infer<typeof PostSchema>

type AuthorType = { name?: string; posts?: z.infer<typeof PostSchema>[] }

export const AuthorSchema: z.ZodType<AuthorType> = z.object({
  name: z.string().exactOptional(),
  posts: z.array(z.lazy(() => PostSchema)).exactOptional(),
})

export type AuthorSchema = z.infer<typeof AuthorSchema>

type NodeType = { children?: NodeType[] }

export const NodeSchema: z.ZodType<NodeType> = z.object({
  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),
})

export type NodeSchema = z.infer<typeof NodeSchema>

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePostSchema = z.infer<typeof CreatePostSchema>

export const UpdatePostSchema = z.object({ title: z.string().exactOptional() })

export type UpdatePostSchema = z.infer<typeof UpdatePostSchema>

export const UserSchema = z.object({ login: z.string().exactOptional() })

export type UserSchema = z.infer<typeof UserSchema>

export const User2Schema = z.object({ id: z.string() })

export type User2Schema = z.infer<typeof User2Schema>

export const ErrorSchema = z.object({ message: z.string() })

export type ErrorSchema = z.infer<typeof ErrorSchema>

export const contract = {
  getPosts: oc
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
    .output(z.array(PostSchema)),
  postPosts: oc
    .meta(openapi({ method: 'POST', path: '/posts', successStatus: 201 }))
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
    .meta(openapi({ method: 'GET', path: '/posts/{postId}', successDescription: 'The post' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(PostSchema),
  putPostsPostId: oc
    .meta(openapi({ method: 'PUT', path: '/posts/{postId}', successDescription: 'Updated' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
        title: z.string().exactOptional(),
      }),
    )
    .output(PostSchema),
  deletePostsPostId: oc
    .meta(openapi({ method: 'DELETE', path: '/posts/{postId}', successStatus: 204 }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    ),
  putPostsPostIdRatings: oc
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
    .output(z.array(z.int())),
  getUsersId: oc
    .meta(openapi({ method: 'GET', path: '/users/{id}' }))
    .input(z.object({ id: z.string() }))
    .output(User2Schema),
  getTree: oc.meta(openapi({ method: 'GET', path: '/tree' })).output(NodeSchema),
  postPostPublished: oc.meta(openapi({ method: 'POST', path: '/postPublished' })).input(PostSchema),
} as const

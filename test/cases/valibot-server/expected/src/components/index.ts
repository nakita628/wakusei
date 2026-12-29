import * as v from 'valibot'

export const PostStatusSchema = v.picklist(['draft', 'published'])

export type PostStatus = v.InferOutput<typeof PostStatusSchema>

export type Post = {
  id: number
  title: string
  status: v.InferOutput<typeof PostStatusSchema>
  replies?: Post[] | undefined
  author?: v.InferOutput<typeof AuthorSchema> | undefined
}

type PostInput = {
  id: number
  title: string
  status: v.InferInput<typeof PostStatusSchema>
  replies?: PostInput[] | undefined
  author?: v.InferInput<typeof AuthorSchema> | undefined
}

export const PostSchema: v.GenericSchema<PostInput, Post> = v.object({
  id: v.pipe(v.number(), v.integer(), v.minValue(1)),
  title: v.pipe(v.string(), v.minCodePoints(1)),
  status: PostStatusSchema,
  replies: v.exactOptional(v.array(v.lazy(() => PostSchema))),
  author: v.exactOptional(v.lazy(() => AuthorSchema)),
})

export type Author = {
  name?: string | undefined
  posts?: v.InferOutput<typeof PostSchema>[] | undefined
}

type AuthorInput = {
  name?: string | undefined
  posts?: v.InferInput<typeof PostSchema>[] | undefined
}

export const AuthorSchema: v.GenericSchema<AuthorInput, Author> = v.object({
  name: v.exactOptional(v.string()),
  posts: v.exactOptional(v.array(v.lazy(() => PostSchema))),
})

export type Node = { children?: Node[] | undefined }

export const NodeSchema: v.GenericSchema<Node> = v.object({
  children: v.exactOptional(v.array(v.lazy(() => NodeSchema))),
})

export const CreatePostSchema = v.object({ title: v.string() })

export type CreatePost = v.InferOutput<typeof CreatePostSchema>

export const UpdatePostSchema = v.object({ title: v.exactOptional(v.string()) })

export type UpdatePost = v.InferOutput<typeof UpdatePostSchema>

export const UserSchema = v.object({ login: v.exactOptional(v.string()) })

export type User = v.InferOutput<typeof UserSchema>

export const User2Schema = v.object({ id: v.string() })

export type User2 = v.InferOutput<typeof User2Schema>

export const ErrorSchema = v.object({ message: v.string() })

export type ErrorType = v.InferOutput<typeof ErrorSchema>

export const LikesSchema = v.object({ count: v.pipe(v.number(), v.integer(), v.minValue(0)) })

export type Likes = v.InferOutput<typeof LikesSchema>

export const CountSchema = v.pipe(v.number(), v.integer(), v.minValue(1))

export type Count = v.InferOutput<typeof CountSchema>

export const FlagSchema = v.boolean()

export type Flag = v.InferOutput<typeof FlagSchema>

export const RevisionSchema = v.intersect([CreatePostSchema, v.object({ reason: v.string() })])

export type Revision = v.InferOutput<typeof RevisionSchema>

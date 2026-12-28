import * as v from 'valibot'

export const PostStatusSchema = v.picklist(['draft', 'published'])

export type PostStatusSchema = v.InferOutput<typeof PostStatusSchema>

type PostType = {
  id: number
  title: string
  status: v.InferOutput<typeof PostStatusSchema>
  replies?: PostType[] | undefined
  author?: v.InferOutput<typeof AuthorSchema> | undefined
}

type PostInput = {
  id: number
  title: string
  status: v.InferInput<typeof PostStatusSchema>
  replies?: PostInput[] | undefined
  author?: v.InferInput<typeof AuthorSchema> | undefined
}

export const PostSchema: v.GenericSchema<PostInput, PostType> = v.object({
  id: v.pipe(v.number(), v.integer(), v.minValue(1)),
  title: v.pipe(v.string(), v.minCodePoints(1)),
  status: PostStatusSchema,
  replies: v.exactOptional(v.array(v.lazy(() => PostSchema))),
  author: v.exactOptional(v.lazy(() => AuthorSchema)),
})

export type PostSchema = v.InferOutput<typeof PostSchema>

type AuthorType = {
  name?: string | undefined
  posts?: v.InferOutput<typeof PostSchema>[] | undefined
}

type AuthorInput = {
  name?: string | undefined
  posts?: v.InferInput<typeof PostSchema>[] | undefined
}

export const AuthorSchema: v.GenericSchema<AuthorInput, AuthorType> = v.object({
  name: v.exactOptional(v.string()),
  posts: v.exactOptional(v.array(v.lazy(() => PostSchema))),
})

export type AuthorSchema = v.InferOutput<typeof AuthorSchema>

type NodeType = { children?: NodeType[] | undefined }

export const NodeSchema: v.GenericSchema<NodeType> = v.object({
  children: v.exactOptional(v.array(v.lazy(() => NodeSchema))),
})

export type NodeSchema = v.InferOutput<typeof NodeSchema>

export const CreatePostSchema = v.object({ title: v.string() })

export type CreatePostSchema = v.InferOutput<typeof CreatePostSchema>

export const UpdatePostSchema = v.object({ title: v.exactOptional(v.string()) })

export type UpdatePostSchema = v.InferOutput<typeof UpdatePostSchema>

export const UserSchema = v.object({ login: v.exactOptional(v.string()) })

export type UserSchema = v.InferOutput<typeof UserSchema>

export const User2Schema = v.object({ id: v.string() })

export type User2Schema = v.InferOutput<typeof User2Schema>

export const ErrorSchema = v.object({ message: v.string() })

export type ErrorSchema = v.InferOutput<typeof ErrorSchema>

export const LikesSchema = v.object({ count: v.pipe(v.number(), v.integer(), v.minValue(0)) })

export type LikesSchema = v.InferOutput<typeof LikesSchema>

export const CountSchema = v.pipe(v.number(), v.integer(), v.minValue(1))

export type CountSchema = v.InferOutput<typeof CountSchema>

export const FlagSchema = v.boolean()

export type FlagSchema = v.InferOutput<typeof FlagSchema>

export const RevisionSchema = v.intersect([CreatePostSchema, v.object({ reason: v.string() })])

export type RevisionSchema = v.InferOutput<typeof RevisionSchema>

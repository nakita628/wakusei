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

export const LikesSchema = z.object({ count: z.int().min(0) })

export type LikesSchema = z.infer<typeof LikesSchema>

export const CountSchema = z.int().min(1)

export type CountSchema = z.infer<typeof CountSchema>

export const FlagSchema = z.boolean()

export type FlagSchema = z.infer<typeof FlagSchema>

export const RevisionSchema = z.intersection(CreatePostSchema, z.object({ reason: z.string() }))

export type RevisionSchema = z.infer<typeof RevisionSchema>

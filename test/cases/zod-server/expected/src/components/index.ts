import * as z from 'zod'

export const PostStatusSchema = z.enum(['draft', 'published'])

export type PostStatus = z.infer<typeof PostStatusSchema>

export type Post = {
  id: number
  title: string
  status: z.infer<typeof PostStatusSchema>
  replies?: Post[]
  author?: z.infer<typeof AuthorSchema>
}

export const PostSchema: z.ZodType<Post> = z.object({
  id: z.int().min(1),
  title: z.string().min(1),
  status: PostStatusSchema,
  replies: z.array(z.lazy(() => PostSchema)).exactOptional(),
  author: z.lazy(() => AuthorSchema).exactOptional(),
})

export type Author = { name?: string; posts?: z.infer<typeof PostSchema>[] }

export const AuthorSchema: z.ZodType<Author> = z.object({
  name: z.string().exactOptional(),
  posts: z.array(z.lazy(() => PostSchema)).exactOptional(),
})

export type Node = { children?: Node[] }

export const NodeSchema: z.ZodType<Node> = z.object({
  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),
})

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePost = z.infer<typeof CreatePostSchema>

export const UpdatePostSchema = z.object({ title: z.string().exactOptional() })

export type UpdatePost = z.infer<typeof UpdatePostSchema>

export const UserSchema = z.object({ login: z.string().exactOptional() })

export type User = z.infer<typeof UserSchema>

export const User2Schema = z.object({ id: z.string() })

export type User2 = z.infer<typeof User2Schema>

export const ErrorSchema = z.object({ message: z.string() })

export type ErrorType = z.infer<typeof ErrorSchema>

export const LikesSchema = z.object({ count: z.int().min(0) })

export type Likes = z.infer<typeof LikesSchema>

export const CountSchema = z.int().min(1)

export type Count = z.infer<typeof CountSchema>

export const FlagSchema = z.boolean()

export type Flag = z.infer<typeof FlagSchema>

export const RevisionSchema = z.intersection(CreatePostSchema, z.object({ reason: z.string() }))

export type Revision = z.infer<typeof RevisionSchema>

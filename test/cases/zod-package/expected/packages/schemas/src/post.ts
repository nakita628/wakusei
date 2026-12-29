import * as z from 'zod'
import { PostStatusSchema } from './postStatus'
import { AuthorSchema } from './author'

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

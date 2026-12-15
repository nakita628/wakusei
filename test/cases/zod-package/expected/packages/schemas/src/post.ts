import * as z from 'zod'
import { PostStatusSchema } from './postStatus'
import { AuthorSchema } from './author'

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

import * as z from 'zod'
import { PostSchema } from './post.js'

export type Author = { name?: string; posts?: z.infer<typeof PostSchema>[] }

export const AuthorSchema: z.ZodType<Author> = z.object({
  name: z.string().exactOptional(),
  posts: z.array(z.lazy(() => PostSchema)).exactOptional(),
})

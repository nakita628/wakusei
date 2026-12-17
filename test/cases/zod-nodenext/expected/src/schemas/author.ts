import * as z from 'zod'
import { PostSchema } from './post.js'

type AuthorType = { name?: string; posts?: z.infer<typeof PostSchema>[] }

export const AuthorSchema: z.ZodType<AuthorType> = z.object({
  name: z.string().exactOptional(),
  posts: z.array(z.lazy(() => PostSchema)).exactOptional(),
})

export type AuthorSchema = z.infer<typeof AuthorSchema>

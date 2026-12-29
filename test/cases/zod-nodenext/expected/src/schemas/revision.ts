import * as z from 'zod'
import { CreatePostSchema } from './createPost.js'

export const RevisionSchema = z.intersection(CreatePostSchema, z.object({ reason: z.string() }))

export type Revision = z.infer<typeof RevisionSchema>

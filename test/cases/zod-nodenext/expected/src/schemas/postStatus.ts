import * as z from 'zod'

export const PostStatusSchema = z.enum(['draft', 'published'])

export type PostStatus = z.infer<typeof PostStatusSchema>

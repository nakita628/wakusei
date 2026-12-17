import * as z from 'zod'

export const PostStatusSchema = z.enum(['draft', 'published'])

export type PostStatusSchema = z.infer<typeof PostStatusSchema>

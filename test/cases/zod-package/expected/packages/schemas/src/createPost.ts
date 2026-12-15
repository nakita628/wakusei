import * as z from 'zod'

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePostSchema = z.infer<typeof CreatePostSchema>

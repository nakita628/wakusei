import * as z from 'zod'

export const LikesSchema = z.object({ count: z.int().min(0) })

export type Likes = z.infer<typeof LikesSchema>

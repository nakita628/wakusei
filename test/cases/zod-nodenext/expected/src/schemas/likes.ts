import * as z from 'zod'

export const LikesSchema = z.object({ count: z.int().min(0) })

export type LikesSchema = z.infer<typeof LikesSchema>

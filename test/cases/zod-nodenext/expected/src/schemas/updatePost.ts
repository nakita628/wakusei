import * as z from 'zod'

export const UpdatePostSchema = z.object({ title: z.string().exactOptional() })

export type UpdatePostSchema = z.infer<typeof UpdatePostSchema>

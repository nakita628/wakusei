import * as z from 'zod'

export const UserSchema = z.object({ login: z.string().exactOptional() })

export type User = z.infer<typeof UserSchema>

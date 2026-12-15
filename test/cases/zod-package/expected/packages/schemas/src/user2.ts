import * as z from 'zod'

export const User2Schema = z.object({ id: z.string() })

export type User2Schema = z.infer<typeof User2Schema>

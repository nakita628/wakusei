import * as z from 'zod'

export const FlagSchema = z.boolean()

export type Flag = z.infer<typeof FlagSchema>

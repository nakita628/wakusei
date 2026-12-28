import * as z from 'zod'

export const FlagSchema = z.boolean()

export type FlagSchema = z.infer<typeof FlagSchema>

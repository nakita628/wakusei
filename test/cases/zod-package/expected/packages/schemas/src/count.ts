import * as z from 'zod'

export const CountSchema = z.int().min(1)

export type Count = z.infer<typeof CountSchema>

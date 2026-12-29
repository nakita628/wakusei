import * as v from 'valibot'

export const FlagSchema = v.boolean()

export type Flag = v.InferOutput<typeof FlagSchema>

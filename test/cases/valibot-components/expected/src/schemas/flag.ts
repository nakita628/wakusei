import * as v from 'valibot'

export const FlagSchema = v.boolean()

export type FlagSchema = v.InferOutput<typeof FlagSchema>

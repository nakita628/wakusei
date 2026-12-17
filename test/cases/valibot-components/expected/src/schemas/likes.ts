import * as v from 'valibot'

export const LikesSchema = v.object({ count: v.pipe(v.number(), v.integer(), v.minValue(0)) })

export type LikesSchema = v.InferOutput<typeof LikesSchema>

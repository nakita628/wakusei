import * as v from 'valibot'

export const XTotalCountHeaderSchema = v.pipe(v.number(), v.integer())

export type XTotalCountHeaderSchema = v.InferOutput<typeof XTotalCountHeaderSchema>

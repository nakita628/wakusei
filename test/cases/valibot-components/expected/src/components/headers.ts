import * as v from 'valibot'

export const XTotalCountHeaderSchema = v.pipe(v.number(), v.integer())

export type XTotalCountHeader = v.InferOutput<typeof XTotalCountHeaderSchema>

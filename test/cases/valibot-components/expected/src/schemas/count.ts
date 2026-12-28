import * as v from 'valibot'

export const CountSchema = v.pipe(v.number(), v.integer(), v.minValue(1))

export type CountSchema = v.InferOutput<typeof CountSchema>

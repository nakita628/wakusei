import * as v from 'valibot'

export const UpdatePostSchema = v.object({ title: v.exactOptional(v.string()) })

export type UpdatePostSchema = v.InferOutput<typeof UpdatePostSchema>

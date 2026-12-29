import * as v from 'valibot'

export const UpdatePostSchema = v.object({ title: v.exactOptional(v.string()) })

export type UpdatePost = v.InferOutput<typeof UpdatePostSchema>

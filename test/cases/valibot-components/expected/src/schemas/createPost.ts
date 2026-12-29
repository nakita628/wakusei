import * as v from 'valibot'

export const CreatePostSchema = v.object({ title: v.string() })

export type CreatePost = v.InferOutput<typeof CreatePostSchema>

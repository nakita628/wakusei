import * as v from 'valibot'
import { PostStatusSchema } from './postStatus'
import { AuthorSchema } from './author'

type PostType = {
  id: number
  title: string
  status: v.InferOutput<typeof PostStatusSchema>
  replies?: PostType[] | undefined
  author?: v.InferOutput<typeof AuthorSchema> | undefined
}

type PostInput = {
  id: number
  title: string
  status: v.InferInput<typeof PostStatusSchema>
  replies?: PostInput[] | undefined
  author?: v.InferInput<typeof AuthorSchema> | undefined
}

export const PostSchema: v.GenericSchema<PostInput, PostType> = v.object({
  id: v.pipe(v.number(), v.integer(), v.minValue(1)),
  title: v.pipe(v.string(), v.minCodePoints(1)),
  status: PostStatusSchema,
  replies: v.exactOptional(v.array(v.lazy(() => PostSchema))),
  author: v.exactOptional(v.lazy(() => AuthorSchema)),
})

export type PostSchema = v.InferOutput<typeof PostSchema>

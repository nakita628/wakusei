import * as v from 'valibot'
import { PostSchema } from '../schemas'

export const PostJsonMediaTypeSchema = PostSchema

export type PostJsonMediaType = v.InferOutput<typeof PostJsonMediaTypeSchema>

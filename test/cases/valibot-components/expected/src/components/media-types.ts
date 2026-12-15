import * as v from 'valibot'
import { PostSchema } from '../schemas'

export const PostJsonMediaTypeSchema = PostSchema

export type PostJsonMediaTypeSchema = v.InferOutput<typeof PostJsonMediaTypeSchema>

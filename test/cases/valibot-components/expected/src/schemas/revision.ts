import * as v from 'valibot'
import { CreatePostSchema } from './createPost'

export const RevisionSchema = v.intersect([CreatePostSchema, v.object({ reason: v.string() })])

export type Revision = v.InferOutput<typeof RevisionSchema>

import * as v from 'valibot'

export const PostStatusSchema = v.picklist(['draft', 'published'])

export type PostStatus = v.InferOutput<typeof PostStatusSchema>

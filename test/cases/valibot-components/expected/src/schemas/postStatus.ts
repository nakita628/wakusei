import * as v from 'valibot'

export const PostStatusSchema = v.picklist(['draft', 'published'])

export type PostStatusSchema = v.InferOutput<typeof PostStatusSchema>

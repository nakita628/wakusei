import * as v from 'valibot'
import { PostSchema } from './post'

type AuthorType = {
  name?: string | undefined
  posts?: v.InferOutput<typeof PostSchema>[] | undefined
}

type AuthorInput = {
  name?: string | undefined
  posts?: v.InferInput<typeof PostSchema>[] | undefined
}

export const AuthorSchema: v.GenericSchema<AuthorInput, AuthorType> = v.object({
  name: v.exactOptional(v.string()),
  posts: v.exactOptional(v.array(v.lazy(() => PostSchema))),
})

export type AuthorSchema = v.InferOutput<typeof AuthorSchema>

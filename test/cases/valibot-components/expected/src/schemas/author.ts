import * as v from 'valibot'
import { PostSchema } from './post'

export type Author = {
  name?: string | undefined
  posts?: v.InferOutput<typeof PostSchema>[] | undefined
}

type AuthorInput = {
  name?: string | undefined
  posts?: v.InferInput<typeof PostSchema>[] | undefined
}

export const AuthorSchema: v.GenericSchema<AuthorInput, Author> = v.object({
  name: v.exactOptional(v.string()),
  posts: v.exactOptional(v.array(v.lazy(() => PostSchema))),
})

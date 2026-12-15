import { PostSchema, ErrorSchema } from '@packages/schemas'

export const BadRequestResponse = {
  description: 'Bad request',
  content: { 'application/json': { schema: ErrorSchema } },
}

export const PostFoundResponse = {
  description: 'The post',
  content: { 'application/json': { schema: PostSchema } },
}

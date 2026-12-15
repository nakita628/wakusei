import { PostSchema, ErrorSchema } from '../schemas'

export const BadRequestResponse = {
  description: 'Bad request',
  content: { 'application/json': { schema: ErrorSchema } },
} as const

export const PostFoundResponse = {
  description: 'The post',
  content: { 'application/json': { schema: PostSchema } },
} as const

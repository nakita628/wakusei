import { CreatePostSchema } from '../schemas'

export const CreatePostRequestBody = {
  required: true,
  content: { 'application/json': { schema: CreatePostSchema } },
} as const

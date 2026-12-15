import { PostSchema } from '../schemas'

export const OnPublishCallback = {
  '{$request.body#/url}': {
    post: {
      requestBody: { content: { 'application/json': { schema: PostSchema } } },
      responses: { '200': { description: 'OK' } },
    },
  },
} as const

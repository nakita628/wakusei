import { ErrorSchema } from '../schemas'

export const PingPathItem = { get: { responses: { '200': { description: 'pong' } } } } as const

export const PostPathItem = {
  get: {
    operationId: 'getPost',
    responses: {
      '200': { $ref: '#/components/responses/PostFound' },
      '404': {
        description: 'No such post',
        content: { 'application/json': { schema: ErrorSchema } },
      },
    },
  },
} as const

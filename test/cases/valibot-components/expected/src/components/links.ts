export const GetPostLink = {
  operationId: 'getPost',
  parameters: { postId: '$response.body#/id' },
} as const

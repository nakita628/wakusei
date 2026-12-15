import { implement } from '@orpc/server'
import { contract } from '../contract'

const os = implement(contract)

export const getPosts = os.getPosts.handler(async ({ input }) => {
  return [{ id: input.limit ?? 1, title: 'post', status: input.status ?? 'draft' }]
})

export const postPosts = os.postPosts.handler(async ({ input }) => {
  return { id: 1, title: input.title, status: 'draft' }
})

export const getPostsPostId = os.getPostsPostId.handler(async ({ input }) => {
  return {
    id: input.postId,
    title: 'post',
    status: 'published',
    replies: [{ id: input.postId + 1, title: 'reply', status: 'draft' }],
    author: { name: 'author', posts: [] },
  }
})

export const putPostsPostId = os.putPostsPostId.handler(async ({ input }) => {
  return { id: input.postId, title: input.title ?? 'untitled', status: 'draft' }
})

export const deletePostsPostId = os.deletePostsPostId.handler(async ({ input }) => {
  return undefined
})

export const putPostsPostIdRatings = os.putPostsPostIdRatings.handler(async ({ input }) =>
  input.query?.replace === true ? input.body : [input.params.postId, ...input.body],
)

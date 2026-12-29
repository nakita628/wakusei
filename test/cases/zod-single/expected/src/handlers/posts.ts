import { implement } from '@orpc/server'
import { contract } from '../../api'

const os = implement(contract)

export const getPosts = os.getPosts.handler(async ({ input }) => {
  return [{ id: input.limit ?? 1, title: 'post', status: input.status ?? 'draft' }]
})

export const postPosts = os.postPosts.handler(async ({ input }) => {
  return { id: 1, title: input.title, status: 'draft' }
})

export const getPostsPostId = os.getPostsPostId.handler(async ({ input, errors }) => {
  if (input.postId > 100) throw errors.NOT_FOUND({ data: { message: `No post ${input.postId}` } })
  return {
    id: input.postId,
    title: 'post',
    status: 'published',
    replies: [{ id: input.postId + 1, title: 'reply', status: 'draft' }],
    author: { name: 'author', posts: [] },
  }
})

export const headPostsPostId = os.headPostsPostId.handler(async ({ input }) => {})

export const putPostsPostId = os.putPostsPostId.handler(async ({ input }) => {
  return { id: input.postId, title: input.title ?? 'untitled', status: 'draft' }
})

export const deletePostsPostId = os.deletePostsPostId.handler(async ({ input }) => {
  return undefined
})

export const patchPostsPostId = os.patchPostsPostId.handler(async ({ input }) => {
  return {
    id: input.params.postId,
    title: input.body.title ?? 'untitled',
    status: input.body.status ?? 'draft',
  }
})

export const putPostsPostIdRatings = os.putPostsPostIdRatings.handler(async ({ input }) =>
  input.query?.replace === true ? input.body : [input.params.postId, ...input.body],
)

export const postPostsPostIdLikes = os.postPostsPostIdLikes.handler(async ({ input }) => {
  return { status: 201, headers: { location: `/posts/${input.postId}/likes` }, body: { count: 1 } }
})

export const postPostsPostIdPins = os.postPostsPostIdPins.handler(async ({ input }) => {})

export const postPostsPostIdAttachments = os.postPostsPostIdAttachments.handler(
  async ({ input }) => {
    return {
      name: input.file.name,
      size: input.file.size,
      ...(input.caption === undefined ? {} : { caption: input.caption }),
    }
  },
)

export const postPostsPostIdEvents = os.postPostsPostIdEvents.handler(async ({ input }) => {
  return {
    postId: input.params.postId,
    payload: input.body.payload,
    ...(input.body.note === undefined ? {} : { note: input.body.note }),
  }
})

export const getPostsPostIdComments = os.getPostsPostIdComments.handler(async ({ input }) => {
  const depth = input.headers?.['x-depth']
  return {
    status: 200,
    headers: { 'x-rate-limit': '60' },
    body: {
      postId: input.params.postId,
      count: input.query.count,
      ...(depth === undefined ? {} : { depth }),
    },
  }
})

export const postPostsPostIdRevisions = os.postPostsPostIdRevisions.handler(async ({ input }) => {
  return { postId: input.params.postId, title: input.body.title, reason: input.body.reason }
})

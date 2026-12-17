import { implement, ORPCError } from '@orpc/server'
import { contract } from '../contract.js'

const os = implement(contract)

export const getPosts = os.getPosts.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const postPosts = os.postPosts.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const getPostsPostId = os.getPostsPostId.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const headPostsPostId = os.headPostsPostId.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const putPostsPostId = os.putPostsPostId.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const deletePostsPostId = os.deletePostsPostId.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const patchPostsPostId = os.patchPostsPostId.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const putPostsPostIdRatings = os.putPostsPostIdRatings.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const postPostsPostIdLikes = os.postPostsPostIdLikes.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
export const postPostsPostIdAttachments = os.postPostsPostIdAttachments.handler(
  async ({ input }) => {
    throw new ORPCError('NOT_IMPLEMENTED')
  },
)

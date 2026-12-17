import { ORPCError } from '@orpc/server'
import { os } from '..'

export const postPostPublished = os.postPostPublished.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

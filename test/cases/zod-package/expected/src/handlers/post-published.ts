import { implement, ORPCError } from '@orpc/server'
import { contract } from '@/contract'

const os = implement(contract)

export const postPostPublished = os.postPostPublished.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

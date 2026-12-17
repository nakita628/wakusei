import { implement, ORPCError } from '@orpc/server'
import { contract } from '@/contract'

const os = implement(contract)

export const getTree = os.getTree.handler(async () => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

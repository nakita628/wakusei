import { implement, ORPCError } from '@orpc/server'
import { contract } from '../contract.js'

const os = implement(contract)

export const postSubscriptions = os.postSubscriptions.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

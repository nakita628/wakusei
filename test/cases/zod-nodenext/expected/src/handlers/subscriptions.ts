import { ORPCError } from '@orpc/server'
import { os } from '../index.js'

export const postSubscriptions = os.postSubscriptions.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

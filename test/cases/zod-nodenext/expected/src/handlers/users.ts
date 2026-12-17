import { ORPCError } from '@orpc/server'
import { os } from '../index.js'

export const getUsersId = os.getUsersId.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

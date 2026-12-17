import { ORPCError } from '@orpc/server'
import { os } from '../index.js'

export const getMe = os.getMe.handler(async ({ input }) => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

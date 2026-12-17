import { ORPCError } from '@orpc/server'
import { os } from '..'

export const getTree = os.getTree.handler(async () => {
  throw new ORPCError('NOT_IMPLEMENTED')
})

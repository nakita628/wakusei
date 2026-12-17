import { implement } from '@orpc/server'
import { contract } from '../../api'

const os = implement(contract)

export const postPostPublished = os.postPostPublished.handler(async ({ input }) => {
  return undefined
})

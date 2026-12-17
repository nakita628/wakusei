import { implement } from '@orpc/server'
import { contract } from '../../api'

const os = implement(contract)

export const postSubscriptions = os.postSubscriptions.handler(async ({ input }) => {
  return { email: input.email, weekly: input.weekly ?? false }
})

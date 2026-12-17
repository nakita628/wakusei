import { implement } from '@orpc/server'
import { contract } from '../../api'

const os = implement(contract)

export const getMe = os.getMe.handler(async ({ input }) => {
  return { user: { id: input.headers['x-user-id'] } }
})

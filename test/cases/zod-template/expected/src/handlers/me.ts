import { implement } from '@orpc/server'
import { contract } from '../contract'

const os = implement(contract)

export const getMe = os.getMe.handler(async ({ input }) => {
  return { user: { id: input.headers['x-user-id'] } }
})

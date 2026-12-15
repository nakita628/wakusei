import { implement } from '@orpc/server'
import { contract } from '../contract'

const os = implement(contract)

export const getUsersId = os.getUsersId.handler(async ({ input }) => {
  return { id: input.id }
})

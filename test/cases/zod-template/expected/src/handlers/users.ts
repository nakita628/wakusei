import { implement, ORPCError } from '@orpc/server'
import { contract } from '../contract'

const os = implement(contract)

function findUser(id: string) {
  if (id === 'missing') throw new ORPCError('NOT_FOUND')
  return { id }
}

export const getUsersId = os.getUsersId.handler(async ({ input }) => {
  return findUser(input.id)
})

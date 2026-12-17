import { os } from '../index.js'
import { ORPCError } from '@orpc/server'

function findUser(id: string) {
  if (id === 'missing') throw new ORPCError('NOT_FOUND')
  return { id }
}

export const getUsersId = os.getUsersId.handler(async ({ input }) => {
  return findUser(input.id)
})

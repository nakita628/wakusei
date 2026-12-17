// See posts.ts. The helper and the import it reads are the user's too: the merge keeps both
// in place, and joins the import to the generated one of the same module.
import { ORPCError } from '@orpc/server'

function findUser(id: string) {
  if (id === 'missing') throw new ORPCError('NOT_FOUND')
  return { id }
}

export const getUsersId = os.handler(async ({ input }) => {
  return findUser(input.id)
})

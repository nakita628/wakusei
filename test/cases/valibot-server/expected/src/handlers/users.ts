import { os, ORPCError } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
import { User2Schema } from '../components'

function findUser(id: string) {
  if (id === 'missing') throw new ORPCError('NOT_FOUND')
  return { id }
}

export const getUsersId = os
  .meta(openapi({ method: 'GET', path: '/users/{id}' }))
  .input(v.object({ id: v.string() }))
  .output(User2Schema)
  .errors({ NOT_FOUND: { message: 'No such user' } })
  .handler(async ({ input }) => {
    return findUser(input.id)
  })

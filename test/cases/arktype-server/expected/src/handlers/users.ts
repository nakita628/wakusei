import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'
import { User2Schema } from '../components'

export const getUsersId = os
  .meta(openapi({ method: 'GET', path: '/users/{id}' }))
  .input(type({ id: type('string') }))
  .output(User2Schema)
  .handler(async ({ input }) => {
    return { id: input.id }
  })

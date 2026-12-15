import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
import { User2Schema } from '../components'

export const getUsersId = os
  .meta(openapi({ method: 'GET', path: '/users/{id}' }))
  .input(v.object({ id: v.string() }))
  .output(User2Schema)
  .handler(async ({ input }) => {
    return { id: input.id }
  })

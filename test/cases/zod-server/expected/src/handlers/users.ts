import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { User2Schema } from '../components'

export const getUsersId = os
  .meta(openapi({ method: 'GET', path: '/users/{id}' }))
  .input(z.object({ id: z.string() }))
  .output(User2Schema)
  .handler(async ({ input }) => {
    return { id: input.id }
  })

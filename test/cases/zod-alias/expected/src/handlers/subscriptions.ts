import { os, ORPCError } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const postSubscriptions = os
  .meta(
    openapi({
      method: 'POST',
      path: '/subscriptions',
      successStatus: 201,
      successDescription: 'Subscribed',
    }),
  )
  .input(z.object({ email: z.string(), weekly: z.stringbool().exactOptional() }))
  .output(z.object({ email: z.string(), weekly: z.boolean() }))
  .handler(async ({ input }) => {
    throw new ORPCError('NOT_IMPLEMENTED')
  })

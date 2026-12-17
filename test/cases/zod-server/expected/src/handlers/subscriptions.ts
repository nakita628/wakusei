import { os } from '@orpc/server'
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
  .errors({ SERVICE_UNAVAILABLE: { message: 'Mail is down' } })
  .handler(async ({ input }) => {
    return { email: input.email, weekly: input.weekly ?? false }
  })

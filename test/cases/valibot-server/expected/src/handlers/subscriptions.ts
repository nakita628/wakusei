import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'

export const postSubscriptions = os
  .meta(
    openapi({
      method: 'POST',
      path: '/subscriptions',
      successStatus: 201,
      successDescription: 'Subscribed',
    }),
  )
  .input(
    v.object({
      email: v.string(),
      weekly: v.exactOptional(
        v.pipe(
          v.string(),
          v.metadata({ type: 'boolean' }),
          v.pipe(
            v.string(),
            v.regex(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i),
            v.transform((input) => /^(?:true|1|yes|on|y|enabled)$/i.test(input)),
          ),
        ),
      ),
    }),
  )
  .output(v.object({ email: v.string(), weekly: v.boolean() }))
  .errors({ SERVICE_UNAVAILABLE: { message: 'Mail is down' } })
  .handler(async ({ input }) => {
    return { email: input.email, weekly: input.weekly ?? false }
  })

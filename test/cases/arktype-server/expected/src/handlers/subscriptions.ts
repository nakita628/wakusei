import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'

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
    type({
      email: 'string',
      'weekly?': type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe((data) =>
        /^(?:true|1|yes|on|y|enabled)$/i.test(data),
      ),
    }),
  )
  .output(type({ email: 'string', weekly: 'boolean' }))
  .errors({ SERVICE_UNAVAILABLE: { message: 'Mail is down' } })
  .handler(async ({ input }) => {
    return { email: input.email, weekly: input.weekly ?? false }
  })

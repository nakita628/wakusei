import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { User2Schema, UserSchema } from '../components'

export const getMe = os
  .meta(
    openapi({
      method: 'GET',
      path: '/me',
      successDescription: 'The caller',
      inputStructure: 'detailed',
    }),
  )
  .input(z.object({ headers: z.object({ 'x-user-id': z.string() }) }))
  .output(
    z.object({
      user: User2Schema,
      profile: z
        .intersection(
          UserSchema,
          z.any().check((ctx) => {
            const val = ctx.value
            if (typeof val !== 'object' || val === null || globalThis.Array.isArray(val)) return
            const result = z
              .looseObject({})
              .refine((val) => ['login'].every((key) => globalThis.Object.hasOwn(val, key)))
              .safeParse(val)
            if (!result.success) {
              for (const issue of result.error.issues) {
                ctx.issues.push({ ...issue, input: ctx.value, continue: true })
              }
            }
          }) as z.ZodType<unknown>,
        )
        .exactOptional(),
    }),
  )
  .handler(async ({ input }) => {
    return { user: { id: input.headers['x-user-id'] } }
  })

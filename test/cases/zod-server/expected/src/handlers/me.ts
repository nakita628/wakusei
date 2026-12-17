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
          z.any().refine(
            (val) =>
              typeof val !== 'object' ||
              val === null ||
              globalThis.Array.isArray(val) ||
              z
                .looseObject({})
                .refine((val) => ['login'].every((key) => globalThis.Object.hasOwn(val, key)))
                .safeParse(val).success,
          ),
        )
        .exactOptional(),
    }),
  )
  .handler(async ({ input }) => {
    return { user: { id: input.headers['x-user-id'] } }
  })

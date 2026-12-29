import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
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
  .input(v.object({ headers: v.object({ 'x-user-id': v.string() }) }))
  .output(
    v.object({
      user: User2Schema,
      profile: v.exactOptional(
        v.intersect([
          UserSchema,
          v.pipe(
            v.unknown(),
            v.check(
              (input) =>
                typeof input !== 'object' ||
                input === null ||
                globalThis.Array.isArray(input) ||
                v.safeParse(
                  v.pipe(
                    v.looseObject({}),
                    v.check((input) =>
                      ['login'].every((key) => globalThis.Object.hasOwn(input, key)),
                    ),
                  ),
                  input,
                ).success,
            ),
          ),
        ]),
      ),
    }),
  )
  .handler(async ({ input }) => {
    return { user: { id: input.headers['x-user-id'] } }
  })

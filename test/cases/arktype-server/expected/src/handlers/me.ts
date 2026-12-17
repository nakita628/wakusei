import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'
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
  .input(type({ headers: type({ 'x-user-id': type('string') }) }))
  .output(
    type({
      user: User2Schema,
      'profile?': type(UserSchema).and(
        type('unknown').narrow(
          (data) =>
            typeof data !== 'object' ||
            data === null ||
            globalThis.Array.isArray(data) ||
            type({ login: 'unknown' }).allows(data),
        ),
      ),
    }),
  )
  .handler(async ({ input }) => {
    return { user: { id: input.headers['x-user-id'] } }
  })

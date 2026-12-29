import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'

export const getSearch = os
  .meta(
    openapi({ method: 'GET', path: '/search', successStatus: 204, successDescription: 'Found' }),
  )
  .input(
    type({
      filter: type('unknown').pipe(
        (data) => {
          if (typeof data !== 'string') return data
          try {
            return globalThis.JSON.parse(data)
          } catch {
            return data
          }
        },
        type({ title: 'string' }),
      ),
    }),
  )
  .handler(async ({ input }) => {})

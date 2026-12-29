import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const getSearch = os
  .meta(
    openapi({ method: 'GET', path: '/search', successStatus: 204, successDescription: 'Found' }),
  )
  .input(
    z.object({
      filter: z.preprocess(
        (val) => {
          if (typeof val !== 'string') return val
          try {
            return globalThis.JSON.parse(val)
          } catch {
            return val
          }
        },
        z.object({ title: z.string() }),
      ),
    }),
  )
  .handler(async ({ input }) => {})

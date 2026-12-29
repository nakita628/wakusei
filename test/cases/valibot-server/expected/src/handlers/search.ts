import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'

export const getSearch = os
  .meta(
    openapi({ method: 'GET', path: '/search', successStatus: 204, successDescription: 'Found' }),
  )
  .input(
    v.object({
      filter: v.pipe(
        v.unknown(),
        v.metadata({
          type: 'object',
          required: ['title'],
          properties: { title: { type: 'string' } },
        }),
        v.transform((input) => {
          if (typeof input !== 'string') return input
          try {
            return globalThis.JSON.parse(input)
          } catch {
            return input
          }
        }),
        v.object({ title: v.string() }),
      ),
    }),
  )
  .handler(async ({ input }) => {})

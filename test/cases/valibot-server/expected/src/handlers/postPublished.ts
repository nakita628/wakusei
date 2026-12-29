import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
import { PostSchema } from '../components'

export const postPostPublished = os
  .meta(openapi({ method: 'POST', path: '/postPublished' }))
  .input(v.optional(PostSchema))
  .handler(async ({ input }) => {
    return undefined
  })

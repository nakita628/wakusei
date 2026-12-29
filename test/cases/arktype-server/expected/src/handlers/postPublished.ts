import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { PostSchema } from '../components'

export const postPostPublished = os
  .meta(openapi({ method: 'POST', path: '/postPublished' }))
  .input(PostSchema.or('undefined'))
  .handler(async ({ input }) => {
    return undefined
  })

import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { NodeSchema } from '../components'

export const getTree = os
  .meta(openapi({ method: 'GET', path: '/tree' }))
  .output(NodeSchema)
  .handler(async () => {
    return { children: [{ children: [] }, {}] }
  })

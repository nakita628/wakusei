import { serve } from '@hono/node-server'
import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { onError } from '@orpc/server'
import { Hono } from 'hono'

import * as router from '@/api/handlers'

// https://orpc.dev/docs/adapters/hono
const handler = new OpenAPIHandler(router, {
  interceptors: [onError((error) => console.error(error))],
})

const app = new Hono()

app.use('/api/*', async (c, next) => {
  const { matched, response } = await handler.handle(c.req.raw)
  if (matched) return c.newResponse(response.body, response)
  await next()
})

serve({ fetch: app.fetch, port: 3000 }, () => console.log('hono: http://localhost:3000'))

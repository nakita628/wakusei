import { serve } from '@hono/node-server'
import { OpenAPIHandler } from '@orpc/openapi/fetch'
import { onError, ORPCError } from '@orpc/server'
import { Hono } from 'hono'

import { router } from '@/api'

// The Hono adapter (https://orpc.dev/docs/adapters/hono): Hono speaks the Fetch API, so the
// fetch handler takes the raw request, and what it does not match goes on to the next route.
const handler = new OpenAPIHandler(router, {
  interceptors: [
    // An `ORPCError` is an answer the handler chose; anything else is a fault.
    onError((error) => {
      if (!(error instanceof ORPCError)) console.error(error)
    }),
  ],
})

const app = new Hono()

app.use('/api/*', async (c, next) => {
  const { matched, response } = await handler.handle(c.req.raw)
  if (matched) return c.newResponse(response.body, response)
  await next()
})

const port = Number(process.env.PORT ?? 3000)

serve({ fetch: app.fetch, port }, () => console.log(`hono: http://localhost:${port}`))

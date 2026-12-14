import { createServer } from 'node:http'

import { OpenAPIHandler } from '@orpc/openapi/node'
import { onError, ORPCError } from '@orpc/server'

import { router } from '@/api'

// oRPC alone: its Node adapter answers on `node:http`, with no framework in between.
const handler = new OpenAPIHandler(router, {
  interceptors: [
    // An `ORPCError` is an answer the handler chose; anything else is a fault.
    onError((error) => {
      if (!(error instanceof ORPCError)) console.error(error)
    }),
  ],
})

const port = Number(process.env.PORT ?? 3000)

createServer(async (req, res) => {
  const { matched } = await handler.handle(req, res)
  if (!matched) res.writeHead(404).end()
}).listen(port, () => console.log(`pure: http://localhost:${port}`))

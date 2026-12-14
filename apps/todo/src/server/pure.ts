import { createServer } from 'node:http'

import { OpenAPIHandler } from '@orpc/openapi/node'
import { onError } from '@orpc/server'

import * as router from '@/api/handlers'

const handler = new OpenAPIHandler(router, {
  interceptors: [onError((error) => console.error(error))],
})

createServer(async (req, res) => {
  const { matched } = await handler.handle(req, res)
  if (!matched) res.writeHead(404).end()
}).listen(3000, () => console.log('pure: http://localhost:3000'))

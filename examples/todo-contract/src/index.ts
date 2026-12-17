import { createServer } from 'node:http'

import { OpenAPIHandler } from '@orpc/openapi/node'
import { implement } from '@orpc/server'

import { contract } from './contract'

// The handler files import `os` from this module: load them here with `import()`, as a
// static import would run them before `os` is defined.
export const os = implement(contract)

// The server starts when this file is run, not when a handler file imports it.
if (import.meta.main) {
  import('./handlers').then((handlers) => {
    const handler = new OpenAPIHandler(os.router(handlers))

    createServer(async (req, res) => {
      const { matched } = await handler.handle(req, res)
      if (!matched) res.writeHead(404).end()
    }).listen(3000, () => console.log('http://localhost:3000'))
  })
}

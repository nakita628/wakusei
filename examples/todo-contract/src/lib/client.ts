import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'

import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, { origin: process.env.API_URL! }),
)

export const orpc = createTanstackQueryUtils(client)

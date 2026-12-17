import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from '../contract.js'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract),
)

import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'

import { contract } from '@/contract'

export type Client = JsonifiedClient<RouterContractClient<typeof contract>>

export const client: Client = createORPCClient(
  new OpenAPILink(contract, { origin: () => globalThis.location.origin }),
)

export const orpc = createTanstackQueryUtils(client)

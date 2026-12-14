import path from 'node:path'

import { Data, Effect } from 'effect'

import { emit } from '../emit/index.js'
import type { BaseUrl, ClientConfig } from './layout.js'
import { makeLocalSpecifier } from './layout.js'
import { packageRootOf } from './packages.js'

/** The client is written into another package than the contract, and `client.import` is unset. */
export class ClientImportError extends Data.TaggedError('ClientImportError')<{
  readonly message: string
}> {}

/**
 * The `origin` of the link. The origin of the page is read on every request, so that importing
 * the client where there is no `location` (a server render, a test) does not fail. A
 * variable is asserted present: the deployment sets it, and a fallback would only hide
 * its absence. A property of an environment object is the module's to answer for.
 */
function makeUrl(baseUrl: BaseUrl) {
  if (typeof baseUrl === 'string') {
    return { imports: [], url: '()=>globalThis.location.origin' } as const
  }
  if (baseUrl.import !== undefined) {
    const name = baseUrl.name ?? 'env'
    return {
      imports: [`import{${name}}from'${baseUrl.import}'`],
      url: `${name}.${baseUrl.env}`,
    } as const
  }
  return { imports: [], url: `${baseUrl.source ?? 'import.meta.env'}.${baseUrl.env}!` } as const
}

/**
 * The client module: one `OpenAPILink` over the contract, and the client typed by it. The
 * base URL is the `origin` of the link; its `url` is the path the handler is mounted at,
 * which the generated paths already carry. With `tanstack-query`, the TanStack Query utils
 * of that client are exported next to it as `orpc`, the name the oRPC guide gives them.
 */
export function makeClient(client: ClientConfig, contractSpecifier: string) {
  const { imports, url } = makeUrl(client.baseUrl)
  const fetch =
    client.credentials === undefined
      ? ''
      : `,fetch:(url,init)=>globalThis.fetch(url,{...init,credentials:'${client.credentials}'})`
  const tanstackQuery = client['tanstack-query'] === true
  return [
    [
      "import{createORPCClient}from'@orpc/client'",
      "import type{RouterContractClient}from'@orpc/contract'",
      "import type{JsonifiedClient}from'@orpc/openapi'",
      "import{OpenAPILink}from'@orpc/openapi/fetch'",
      ...(tanstackQuery ? ["import{createTanstackQueryUtils}from'@orpc/tanstack-query'"] : []),
      `import{contract}from'${contractSpecifier}'`,
      ...imports,
    ].join('\n'),
    // OpenAPILink carries every value as JSON, so the outputs are typed as what JSON gives
    // back (a `Date` as a string), as the oRPC guide types such a client.
    'export type Client=JsonifiedClient<RouterContractClient<typeof contract>>',
    `export const client:Client=createORPCClient(new OpenAPILink(contract,{origin:${url}${fetch}}))`,
    ...(tanstackQuery ? ['export const orpc=createTanstackQueryUtils(client)'] : []),
  ].join('\n\n')
}

/**
 * Writes the client of the contract in `contractFile` to `client.output`, resolved against
 * `base`. The contract is imported by `client.import`, or else relatively (under
 * `pathAlias` inside `<base>/src`), which only works inside the package of the contract.
 */
export function writeClient(
  client: ClientConfig,
  contractFile: string,
  base: string,
  pathAlias: string | undefined,
) {
  return Effect.gen(function* () {
    const file = path.resolve(base, client.output ?? 'src/client.ts')
    const dir = path.dirname(file)
    if (client.import === undefined) {
      const [own, contract] = yield* Effect.all(
        [packageRootOf(dir), packageRootOf(path.dirname(contractFile))],
        { concurrency: 'unbounded' },
      )
      if (own !== contract) {
        return yield* new ClientImportError({
          message: `${file} imports the contract from another package: set client.import to the name of the package ${contractFile} is written into.`,
        })
      }
    }
    const specifier = client.import ?? makeLocalSpecifier(base, pathAlias, dir, contractFile)
    return yield* emit(makeClient(client, specifier), dir, file)
  })
}

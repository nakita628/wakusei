import path from 'node:path'

import { Data, Effect } from 'effect'

import { emit } from '../emit/index.js'
import { readFile } from '../file/index.js'
import type { ClientParts } from '../merge/client.js'
import { makeClientFile, mergeClientFile } from '../merge/client.js'
import type { BaseUrl, ClientConfig, ModuleSpelling } from './layout.js'
import { makeLocalSpecifier } from './layout.js'
import { packageRootOf } from './packages.js'

/** The client is written into another package than the contract, and `client.import` is unset. */
export class ClientImportError extends Data.TaggedError('ClientImportError')<{
  readonly message: string
}> {}

/**
 * The client file that is there has several `OpenAPILink`, and no one of them can be read as
 * the link of `client`: the run stops before it writes the options of the config into a link
 * of the user's.
 */
export class ClientLinkError extends Data.TaggedError('ClientLinkError')<{
  readonly message: string
}> {}

/**
 * The `origin` of the link, and what it imports. The link takes the origin of the page when
 * it is given none, so the default writes nothing. A variable is asserted present: the
 * deployment sets it, and a fallback would only hide its absence. A property of an
 * environment object is the module's to answer for.
 */
function makeOrigin(baseUrl: BaseUrl) {
  if (typeof baseUrl === 'string') return { imports: [], options: [] } as const
  if (baseUrl.import !== undefined) {
    const name = baseUrl.name ?? 'env'
    return {
      imports: [{ source: baseUrl.import, name, pinned: true }],
      options: [{ key: 'origin', value: `${name}.${baseUrl.env}` }],
    } as const
  }
  return {
    imports: [],
    options: [{ key: 'origin', value: `${baseUrl.source ?? 'import.meta.env'}.${baseUrl.env}!` }],
  } as const
}

/**
 * What the config decides of the client module: one `OpenAPILink` over the contract, and the
 * client typed by it. The base URL is the `origin` of the link; its `url` is the path the
 * handler is mounted at, which the generated paths already carry. With `tanstack-query`,
 * the TanStack Query utils of that client are exported next to it as `orpc`, the name the
 * oRPC guide gives them.
 */
function makeClientParts(client: ClientConfig, contractSpecifier: string): ClientParts {
  const origin = makeOrigin(client.baseUrl)
  const tanstackQuery = client['tanstack-query'] === true
  return {
    imports: [
      { source: '@orpc/client', name: 'createORPCClient' },
      { source: '@orpc/contract', name: 'RouterContractClient', type: true },
      { source: '@orpc/openapi', name: 'JsonifiedClient', type: true },
      { source: '@orpc/openapi/fetch', name: 'OpenAPILink' },
      ...(tanstackQuery
        ? [{ source: '@orpc/tanstack-query', name: 'createTanstackQueryUtils' }]
        : []),
      { source: contractSpecifier, name: 'contract', pinned: true },
      ...origin.imports,
    ],
    options: [
      ...origin.options,
      ...(client.credentials === undefined
        ? []
        : [
            {
              key: 'fetch',
              value: `(url,init)=>globalThis.fetch(url,{...init,credentials:'${client.credentials}'})`,
            },
          ]),
    ],
    tanstackQuery,
  }
}

/**
 * Writes the client of the contract in `contractFile` to `client.output`, resolved against
 * `base`, into the file that is there when there is one. The contract is imported by `client.import`, or else relatively (under
 * `pathAlias` inside `<base>/src`, and with the import extension of `spelling`), which only
 * works inside the package of the contract.
 */
export function writeClient(
  client: ClientConfig,
  contractFile: string,
  base: string,
  spelling: ModuleSpelling,
) {
  return Effect.gen(function* () {
    const file = path.resolve(base, client.output ?? 'src/lib/client.ts')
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
    const specifier = client.import ?? makeLocalSpecifier(base, spelling, dir, contractFile)
    const parts = makeClientParts(client, specifier)
    // A client that is there is kept: the link takes options the config knows nothing of.
    const existing = yield* readFile(file)
    const merged =
      existing === null ? { code: makeClientFile(parts) } : mergeClientFile(existing, parts)
    if ('problem' in merged) {
      return yield* new ClientLinkError({ message: `cannot update ${file}: ${merged.problem}.` })
    }
    const { code } = merged
    // A client that needs nothing is not written again: it may be one that does not parse.
    return yield* code === existing ? Effect.void : emit(code, file)
  })
}

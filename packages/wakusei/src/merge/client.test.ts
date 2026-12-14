import { describe, expect, it } from 'vite-plus/test'

import type { ClientParts } from './client.js'
import { makeClientFile, mergeClientFile } from './client.js'

const parts: ClientParts = {
  imports: [
    { source: '@orpc/client', name: 'createORPCClient' },
    { source: '@orpc/contract', name: 'RouterContractClient', type: true },
    { source: '@orpc/openapi', name: 'JsonifiedClient', type: true },
    { source: '@orpc/openapi/fetch', name: 'OpenAPILink' },
    { source: './contract', name: 'contract', pinned: true },
  ],
  options: [],
  tanstackQuery: false,
}

const withOrigin: ClientParts = { ...parts, options: [{ key: 'origin', value: 'env.API_URL' }] }

const withQuery: ClientParts = {
  ...parts,
  imports: [...parts.imports, { source: '@orpc/tanstack-query', name: 'createTanstackQueryUtils' }],
  tanstackQuery: true,
}

describe('makeClientFile', () => {
  it('writes the link with no options when the config sets none', () => {
    expect(makeClientFile(parts)).toBe(
      "import {createORPCClient} from '@orpc/client'\nimport type {RouterContractClient} from '@orpc/contract'\nimport type {JsonifiedClient} from '@orpc/openapi'\nimport {OpenAPILink} from '@orpc/openapi/fetch'\nimport {contract} from './contract'\n\nexport const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract))",
    )
  })

  it('writes the options the config sets, and orpc after the client', () => {
    expect(
      makeClientFile({ ...withQuery, options: withOrigin.options }).split('\n\n'),
    ).toStrictEqual([
      "import {createORPCClient} from '@orpc/client'\nimport type {RouterContractClient} from '@orpc/contract'\nimport type {JsonifiedClient} from '@orpc/openapi'\nimport {OpenAPILink} from '@orpc/openapi/fetch'\nimport {contract} from './contract'\nimport {createTanstackQueryUtils} from '@orpc/tanstack-query'",
      'export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract,{origin:env.API_URL}))',
      'export const orpc=createTanstackQueryUtils(client)',
    ])
  })
})

/** The generated client with `options` written as the options of its link, merged. */
function mergeOptions(options: string) {
  return mergeClientFile(
    makeClientFile(parts).replace('OpenAPILink(contract)', `OpenAPILink(contract, ${options})`),
    withOrigin,
  )
}

describe('mergeClientFile', () => {
  it('leaves a file that already has everything as it is', () => {
    const existing = makeClientFile(withQuery)
    expect(mergeClientFile(existing, withQuery)).toBe(existing)
  })

  it('writes a missing option first and keeps the others', () => {
    expect(
      mergeClientFile(
        makeClientFile(parts).replace(
          'OpenAPILink(contract)',
          'OpenAPILink(contract, { headers: { a: "b" } })',
        ),
        withOrigin,
      ),
    ).toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'

export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract, {origin:env.API_URL, headers: { a: "b" } }))`)
  })

  it('replaces the value of an option the config sets, a shorthand or a method included', () => {
    expect(mergeOptions("{ url: '/api', origin: 'http://old' }"))
      .toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'

export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract, { url: '/api', origin: env.API_URL }))`)
    expect(mergeOptions('{ origin }')).toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'

export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract, { origin:env.API_URL }))`)
    expect(mergeOptions('{ origin() { return "x" } }'))
      .toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'

export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract, { origin:env.API_URL }))`)
    expect(mergeOptions('{}')).toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'

export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract, {origin:env.API_URL}))`)
  })

  it('leaves options that are not an object literal to the user', () => {
    const existing = makeClientFile(parts).replace(
      'OpenAPILink(contract)',
      'OpenAPILink(contract, options)',
    )
    expect(mergeClientFile(existing, withOrigin)).toBe(existing)
  })

  it('finds the link in a statement of its own, with a client context', () => {
    const existing = `import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from './contract'

type ClientContext = { token?: string }

const link = new OpenAPILink<ClientContext>(contract)

export const client: JsonifiedClient<RouterContractClient<typeof contract, ClientContext>> =
  createORPCClient(link)
`
    expect(mergeClientFile(existing, withOrigin)).toBe(
      existing.replace(
        'OpenAPILink<ClientContext>(contract)',
        'OpenAPILink<ClientContext>(contract,{origin:env.API_URL})',
      ),
    )
  })

  it('adds a missing name to the named import of its source, or as a line of its own', () => {
    const existing = `import { onError } from '@orpc/client'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from './contract'

export const client = createORPCClient(new OpenAPILink(contract))
`
    expect(mergeClientFile(existing, parts))
      .toBe(`import { createORPCClient,onError } from '@orpc/client'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from './contract'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'

export const client = createORPCClient(new OpenAPILink(contract))
`)
  })

  it('moves the import of the contract to where the config has it, and no other', () => {
    const existing = makeClientFile(parts).replace(
      "import {createORPCClient} from '@orpc/client'",
      "import {createORPCClient} from './orpc'",
    )
    expect(
      mergeClientFile(existing, {
        ...parts,
        imports: parts.imports.map((entry) =>
          entry.name === 'contract' ? { ...entry, source: '@/contract' } : entry,
        ),
      }),
    ).toBe(existing.replace("'./contract'", "'@/contract'"))
  })

  it('adds orpc when the config asks for it, and takes out what it wrote when it no longer does', () => {
    const added = mergeClientFile(`${makeClientFile(parts)}\n`, withQuery)
    expect(added).toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'
import {createTanstackQueryUtils} from '@orpc/tanstack-query'

export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract))


export const orpc=createTanstackQueryUtils(client)
`)
    const removed = mergeClientFile(added, parts)
    expect(removed).toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'


export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract))



`)
  })

  it('keeps an orpc the user built another way', () => {
    const existing = `${makeClientFile(parts)}\n\nexport const orpc = makeUtils(client)\n`
    expect(mergeClientFile(existing, parts)).toBe(existing)
    expect(mergeClientFile(existing, withQuery)).toBe(`import {createORPCClient} from '@orpc/client'
import type {RouterContractClient} from '@orpc/contract'
import type {JsonifiedClient} from '@orpc/openapi'
import {OpenAPILink} from '@orpc/openapi/fetch'
import {contract} from './contract'
import {createTanstackQueryUtils} from '@orpc/tanstack-query'

export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract))

export const orpc = makeUtils(client)
`)
  })

  it('returns a file that does not parse as it is', () => {
    expect(mergeClientFile('export const client = (', withOrigin)).toBe('export const client = (')
  })

  it('writes the file anew when it has no link or no client', () => {
    expect(mergeClientFile('export const client = 1\n', parts)).toBe(makeClientFile(parts))
    expect(mergeClientFile('const link = new OpenAPILink(contract)\n', parts)).toBe(
      makeClientFile(parts),
    )
  })
})

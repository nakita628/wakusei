// Drives the generated routers over HTTP through oRPC's OpenAPIHandler: the procedures are
// the generated chains (route, coerced input, output) with the handler bodies from
// overlays/handlers merged in, so each request checks generation, merge and validation at once.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { OpenAPIHandler } from '@orpc/openapi/fetch'
import type { AnyRouter } from '@orpc/server'
import { QueryClient } from '@tanstack/query-core'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

const generated = path.resolve(import.meta.dirname, '..', '__generated__')

/** A request against one case's router, answered with its status and parsed body. */
async function makeRequest(name: string) {
  const router: AnyRouter = await import(
    pathToFileURL(path.join(generated, name, 'src', 'handlers', 'index.ts')).href
  )
  const handler = new OpenAPIHandler(router)
  return async (method: string, url: string, body?: unknown) => {
    const { matched, response } = await handler.handle(
      new Request(`http://localhost${url}`, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      }),
    )
    if (!matched) return { status: 'unmatched' }
    const text = await response.text()
    const parsed: unknown = text === '' ? undefined : JSON.parse(text)
    return {
      status: response.status,
      body:
        response.status >= 400 && typeof parsed === 'object' && parsed !== null && 'code' in parsed
          ? { code: parsed.code }
          : parsed,
    }
  }
}

// zod-alias imports through `@/`, which only its tsconfig maps; it is covered by typecheck.
describe.each(['zod-server', 'valibot-server', 'arktype-server', 'zod-template'])('%s', (name) => {
  it('coerces query parameters from the wire and validates them', async () => {
    const request = await makeRequest(name)
    expect(await request('GET', '/posts?limit=10&status=published')).toStrictEqual({
      status: 200,
      body: [{ id: 10, title: 'post', status: 'published' }],
    })
    expect(await request('GET', '/posts?limit=0')).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    expect(await request('GET', '/posts?status=archived')).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
  })

  it('validates a request body and answers with the success status', async () => {
    const request = await makeRequest(name)
    expect(await request('POST', '/posts', { title: 'hi' })).toStrictEqual({
      status: 201,
      body: { id: 1, title: 'hi', status: 'draft' },
    })
    expect(await request('POST', '/posts', {})).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
  })

  it('merges path parameters with the body and answers a recursive schema', async () => {
    const request = await makeRequest(name)
    expect(await request('GET', '/posts/5')).toStrictEqual({
      status: 200,
      body: {
        id: 5,
        title: 'post',
        status: 'published',
        replies: [{ id: 6, title: 'reply', status: 'draft' }],
        author: { name: 'author', posts: [] },
      },
    })
    expect(await request('PUT', '/posts/3', { title: 'x' })).toStrictEqual({
      status: 200,
      body: { id: 3, title: 'x', status: 'draft' },
    })
    expect(await request('DELETE', '/posts/3')).toStrictEqual({ status: 204, body: undefined })
  })

  it('validates an array body next to a path and a query parameter', async () => {
    const request = await makeRequest(name)
    expect(await request('PUT', '/posts/7/ratings', [1, 2])).toStrictEqual({
      status: 200,
      body: [7, 1, 2],
    })
    expect(await request('PUT', '/posts/7/ratings?replace=true', [1, 2])).toStrictEqual({
      status: 200,
      body: [1, 2],
    })
    // A missing body, an element that is no rating, and a path parameter that is no id.
    expect(await request('PUT', '/posts/7/ratings')).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    expect(await request('PUT', '/posts/7/ratings', [1, 'two'])).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    expect(await request('PUT', '/posts/7/ratings', { 0: 1 })).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    expect(await request('PUT', '/posts/0/ratings', [1])).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
  })

  it('resolves a colliding schema name, a self-cycle and a webhook', async () => {
    const request = await makeRequest(name)
    expect(await request('GET', '/users/abc')).toStrictEqual({ status: 200, body: { id: 'abc' } })
    expect(await request('GET', '/tree')).toStrictEqual({
      status: 200,
      body: { children: [{ children: [] }, {}] },
    })
    expect(
      await request('POST', '/postPublished', { id: 1, title: 'published', status: 'published' }),
    ).toStrictEqual({ status: 200, body: undefined })
  })
})

describe('zod-template client', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('calls the procedures through the generated client and its OpenAPILink', async () => {
    const dir = path.join(generated, 'zod-template', 'src')
    const router: AnyRouter = await import(
      pathToFileURL(path.join(dir, 'handlers', 'index.ts')).href
    )
    const handler = new OpenAPIHandler(router)
    // The client reads API_URL when it is imported and sends its requests through fetch, which
    // hands them to the handler instead of the network.
    vi.stubEnv('API_URL', 'http://localhost:3000')
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const { response } = await handler.handle(new Request(url, init))
      return response ?? new Response(null, { status: 404 })
    })
    const { client } = await import(pathToFileURL(path.join(dir, 'lib', 'client.ts')).href)
    expect(await client.getPosts({ limit: 10, status: 'published' })).toStrictEqual([
      { id: 10, title: 'post', status: 'published' },
    ])
    expect(await client.postPosts({ title: 'hi' })).toStrictEqual({
      id: 1,
      title: 'hi',
      status: 'draft',
    })
    const rejected = await client.getPosts({ limit: 0 }).catch((error: unknown) => error)
    // The error as oRPC serializes it: what the client was sent.
    expect(rejected.toJSON()).toStrictEqual({
      defined: false,
      code: 'BAD_REQUEST',
      message: 'Input validation failed',
      data: { issues: [{ message: 'Too small: expected number to be >=1', path: ['limit'] }] },
    })
  })

  it('fetches and mutates through the TanStack Query utils of the generated client', async () => {
    const dir = path.join(generated, 'zod-template', 'src')
    const router: AnyRouter = await import(
      pathToFileURL(path.join(dir, 'handlers', 'index.ts')).href
    )
    const handler = new OpenAPIHandler(router)
    vi.stubEnv('API_URL', 'http://localhost:3000')
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const { response } = await handler.handle(new Request(url, init))
      return response ?? new Response(null, { status: 404 })
    })
    const { orpc } = await import(pathToFileURL(path.join(dir, 'lib', 'client.ts')).href)
    const queryClient = new QueryClient()
    const options = orpc.getPosts.queryOptions({ input: { limit: 10, status: 'published' } })
    expect(await queryClient.query(options)).toStrictEqual([
      { id: 10, title: 'post', status: 'published' },
    ])
    // The query is cached under the key the utils hand out for the same input.
    expect(
      queryClient.getQueryData(
        orpc.getPosts.queryKey({ input: { limit: 10, status: 'published' } }),
      ),
    ).toStrictEqual([{ id: 10, title: 'post', status: 'published' }])
    const mutation = queryClient
      .getMutationCache()
      .build(queryClient, orpc.postPosts.mutationOptions())
    expect(await mutation.execute({ title: 'hi' })).toStrictEqual({
      id: 1,
      title: 'hi',
      status: 'draft',
    })
  })
})

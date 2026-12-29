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

/** The init of a request: a form body as it is, so that it keeps its own type; any other as JSON. */
function makeInit(method: string, body: unknown, headers: HeadersInit | undefined): RequestInit {
  const init = { method, headers: new Headers(headers) }
  if (body === undefined) return init
  if (body instanceof FormData || body instanceof URLSearchParams) return { ...init, body }
  init.headers.set('content-type', 'application/json')
  return { ...init, body: JSON.stringify(body) }
}

/** The response headers the document requires, by the name a response has them under. */
const REQUIRED_HEADERS = new Set(['location', 'x-rate-limit'])

/**
 * A request against one case's router, answered with its status, its parsed body and the
 * headers the document requires of it, when it has them. An error the procedure declares
 * (`defined`) comes whole; any other by its code alone.
 */
async function makeRequest(name: string) {
  const router: AnyRouter = await import(
    pathToFileURL(path.join(generated, name, 'src', 'handlers', 'index.ts')).href
  )
  const handler = new OpenAPIHandler(router)
  return async (method: string, url: string, body?: unknown, init?: HeadersInit) => {
    const { matched, response } = await handler.handle(
      new Request(`http://localhost${url}`, makeInit(method, body, init)),
    )
    if (!matched) return { status: 'unmatched' }
    const text = await response.text()
    const parsed: unknown = text === '' ? undefined : JSON.parse(text)
    const headers = [...response.headers].filter(([key]) => REQUIRED_HEADERS.has(key))
    return {
      status: response.status,
      body:
        response.status >= 400 &&
        typeof parsed === 'object' &&
        parsed !== null &&
        'code' in parsed &&
        !('defined' in parsed && parsed.defined === true)
          ? { code: parsed.code }
          : parsed,
      ...Object.fromEntries(headers),
    }
  }
}

// zod-nodenext imports with `.js`, as Node resolves it, and the handlers of zod-single import
// the contract from its one file. zod-alias and zod-package import through `@/`, which only
// their tsconfig maps; they are covered by typecheck.
describe.each([
  'zod-server',
  'valibot-server',
  'arktype-server',
  'zod-template',
  'zod-nodenext',
  'zod-single',
])('%s', (name) => {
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

  it('resolves a colliding schema name, a self-cycle and a webhook with an optional body', async () => {
    const request = await makeRequest(name)
    expect(await request('GET', '/users/abc')).toStrictEqual({ status: 200, body: { id: 'abc' } })
    expect(await request('GET', '/tree')).toStrictEqual({
      status: 200,
      body: { children: [{ children: [] }, {}] },
    })
    expect(
      await request('POST', '/postPublished', { id: 1, title: 'published', status: 'published' }),
    ).toStrictEqual({ status: 200, body: undefined })
    // The webhook's request body is optional: it may be absent, but one that is sent is checked.
    expect(await request('POST', '/postPublished')).toStrictEqual({ status: 200, body: undefined })
    expect(await request('POST', '/postPublished', {})).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
  })

  it('routes HEAD on its own, and leaves OPTIONS out', async () => {
    const request = await makeRequest(name)
    // The generated stub, whose body is empty: it has no output to return.
    expect(await request('HEAD', '/posts/5')).toStrictEqual({ status: 200, body: undefined })
    expect(await request('HEAD', '/posts/0')).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    expect(await request('OPTIONS', '/posts')).toStrictEqual({ status: 'unmatched' })
  })

  it('reads the query of a DELETE, and checks the properties of a body together', async () => {
    const request = await makeRequest(name)
    expect(await request('DELETE', '/posts/3?cascade=true')).toStrictEqual({
      status: 204,
      body: undefined,
    })
    expect(await request('DELETE', '/posts/3?cascade=maybe')).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    expect(await request('PATCH', '/posts/3', { title: 'x' })).toStrictEqual({
      status: 200,
      body: { id: 3, title: 'x', status: 'draft' },
    })
    // minProperties: 1
    expect(await request('PATCH', '/posts/3', {})).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
  })

  it('answers an optional body that requires a key next to a path parameter, sent or not', async () => {
    const request = await makeRequest(name)
    expect(await request('POST', '/posts/3/pins')).toStrictEqual({ status: 204, body: undefined })
    expect(await request('POST', '/posts/3/pins', { note: 'x' })).toStrictEqual({
      status: 204,
      body: undefined,
    })
    expect(await request('POST', '/posts/3/pins', {})).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
  })

  it('parses a query parameter given by JSON content before the check', async () => {
    const request = await makeRequest(name)
    const search = (filter: string) => request('GET', `/search?${new URLSearchParams({ filter })}`)
    expect(await search('{"title":"ok"}')).toStrictEqual({ status: 204, body: undefined })
    // An object without `title`, text that is no JSON and a plain string.
    expect(await Promise.all(['{}', '{"title":', 'ok'].map(search))).toStrictEqual(
      Array.from({ length: 3 }, () => ({ status: 400, body: { code: 'BAD_REQUEST' } })),
    )
    expect(await request('GET', '/search')).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
  })

  it('requires a body key that has no property, and hands its value over as it was sent', async () => {
    const request = await makeRequest(name)
    expect(await request('POST', '/posts/3/events', {})).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    expect(await request('POST', '/posts/3/events', { payload: null })).toStrictEqual({
      status: 200,
      body: { postId: 3, payload: null },
    })
    expect(
      await request('POST', '/posts/3/events', { payload: 'hello', note: null }),
    ).toStrictEqual({ status: 200, body: { postId: 3, payload: 'hello', note: null } })
  })

  it('checks the properties of the component a body extends, and hands over those of both', async () => {
    const request = await makeRequest(name)
    expect(
      await request('POST', '/posts/3/revisions', { title: 'B', reason: 'typo' }),
    ).toStrictEqual({ status: 200, body: { postId: 3, title: 'B', reason: 'typo' } })
    // The extended component's property left out or of another type, then the extending one's.
    const rejected = await Promise.all(
      [{ reason: 'typo' }, { reason: 'typo', title: 42 }, { title: 'B' }].map((body) =>
        request('POST', '/posts/3/revisions', body),
      ),
    )
    expect(rejected).toStrictEqual(
      Array.from({ length: 3 }, () => ({ status: 400, body: { code: 'BAD_REQUEST' } })),
    )
  })

  it('answers with the status the handler picks, and the header that status requires', async () => {
    const request = await makeRequest(name)
    expect(await request('POST', '/posts/5/likes')).toStrictEqual({
      status: 201,
      body: { count: 1 },
      location: '/posts/5/likes',
    })
  })

  it('reads a value that names a component from its text, wherever it arrives', async () => {
    const request = await makeRequest(name)
    expect(
      await request('GET', '/posts/5/comments?count=3', undefined, { 'x-depth': '2' }),
    ).toStrictEqual({
      status: 200,
      body: { postId: 5, count: 3, depth: 2 },
      'x-rate-limit': '60',
    })
    // Left out, out of its bounds or no integer: in the query, the path and the header.
    const rejected = await Promise.all([
      request('GET', '/posts/5/comments'),
      request('GET', '/posts/5/comments?count=0'),
      request('GET', '/posts/5/comments?count=abc'),
      request('GET', '/posts/0/comments?count=3'),
      request('GET', '/posts/5/comments?count=3', undefined, { 'x-depth': '6' }),
    ])
    expect(rejected).toStrictEqual(
      Array.from({ length: 5 }, () => ({ status: 400, body: { code: 'BAD_REQUEST' } })),
    )
  })

  it('takes a header parameter, a multipart form and a URL-encoded form', async () => {
    const request = await makeRequest(name)
    expect(await request('GET', '/me', undefined, { 'x-user-id': 'u1' })).toStrictEqual({
      status: 200,
      body: { user: { id: 'u1' } },
    })
    expect(await request('GET', '/me')).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    const form = new FormData()
    form.set('file', new File(['hello'], 'hello.txt', { type: 'text/plain' }))
    form.set('caption', 'greeting')
    expect(await request('POST', '/posts/5/attachments', form)).toStrictEqual({
      status: 201,
      body: { name: 'hello.txt', size: 5, caption: 'greeting' },
    })
    expect(await request('POST', '/posts/5/attachments', new FormData())).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
    // The values of a URL-encoded form are read from their text.
    expect(
      await request(
        'POST',
        '/subscriptions',
        new URLSearchParams({ email: 'a@b.c', weekly: 'true' }),
      ),
    ).toStrictEqual({ status: 201, body: { email: 'a@b.c', weekly: true } })
    expect(
      await request(
        'POST',
        '/subscriptions',
        new URLSearchParams({ email: 'a@b.c', weekly: 'maybe' }),
      ),
    ).toStrictEqual({ status: 400, body: { code: 'BAD_REQUEST' } })
  })

  it('keeps a helper of the handler file and the import it reads', async () => {
    const request = await makeRequest(name)
    // The document's 404 has no body: the ORPCError the helper throws is the defined error.
    expect(await request('GET', '/users/missing')).toStrictEqual({
      status: 404,
      body: { defined: true, code: 'NOT_FOUND', message: 'Not Found' },
    })
  })

  it("answers the document's errors with their status, as the handler throws them", async () => {
    const request = await makeRequest(name)
    // Thrown through `errors`: the message is the response's description, the data checked.
    expect(await request('GET', '/posts/101')).toStrictEqual({
      status: 404,
      body: {
        defined: true,
        code: 'NOT_FOUND',
        message: 'No such post',
        data: { message: 'No post 101' },
      },
    })
    // oRPC's own BAD_REQUEST, whose data the document's 400 body does not describe.
    expect(await request('POST', '/posts', { title: 1 })).toStrictEqual({
      status: 400,
      body: { code: 'BAD_REQUEST' },
    })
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
    // Detailed output: the link hands back the status, the headers and the body.
    const liked = await client.postPostsPostIdLikes({ postId: 5 })
    expect([liked.status, liked.headers.location, liked.body]).toStrictEqual([
      201,
      '/posts/5/likes',
      { count: 1 },
    ])
    // A header parameter is passed in `headers`, under its lower-case name.
    expect(await client.getMe({ headers: { 'x-user-id': 'u1' } })).toStrictEqual({
      user: { id: 'u1' },
    })
    // Parameters that name a component, sent as a number or as its text: the same request.
    const inputs = [
      { params: { postId: 5 }, query: { count: 3 } },
      { params: { postId: '5' }, query: { count: '3' } },
    ]
    const comments = await Promise.all(inputs.map((input) => client.getPostsPostIdComments(input)))
    expect(
      comments.map(({ status, headers, body }) => [status, headers['x-rate-limit'], body]),
    ).toStrictEqual([
      [200, '60', { postId: 5, count: 3 }],
      [200, '60', { postId: 5, count: 3 }],
    ])
    const rejected = await client.getPosts({ limit: 0 }).catch((error: unknown) => error)
    // The error as oRPC serializes it: what the client was sent.
    expect(rejected.toJSON()).toStrictEqual({
      defined: false,
      code: 'BAD_REQUEST',
      message: 'Input validation failed',
      data: { issues: [{ message: 'Too small: expected number to be >=1', path: ['limit'] }] },
    })
    // A typed error of the document's 404: the client reads it as defined, with its data.
    const notFound = await client.getPostsPostId({ postId: 101 }).catch((error: unknown) => error)
    expect(notFound.toJSON()).toStrictEqual({
      defined: true,
      code: 'NOT_FOUND',
      message: 'No such post',
      data: { message: 'No post 101' },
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

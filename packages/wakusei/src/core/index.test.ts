import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { parseConfig } from '../config/index.js'
import { OpenAPIError } from '../openapi/index.js'
import { ClientImportError, ClientLinkError } from './client.js'
import { HandlerMergeError } from './handler-files.js'
import { orpc, RouteConflictError } from './index.js'
import { PackageError } from './packages.js'

const SPEC = `
openapi: 3.1.0
info:
  title: Test API
  version: 1.0.0
paths:
  /posts:
    get:
      operationId: listPosts
      parameters:
        - name: limit
          in: query
          schema:
            type: integer
            minimum: 1
            maximum: 100
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: "#/components/schemas/Post"
    post:
      operationId: createPost
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: "#/components/schemas/CreatePost"
      responses:
        "201":
          description: Created
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Post"
  /posts/{postId}:
    get:
      operationId: getPost
      parameters:
        - name: postId
          in: path
          required: true
          schema:
            type: integer
            minimum: 1
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Post"
    delete:
      operationId: deletePost
      parameters:
        - name: postId
          in: path
          required: true
          schema:
            type: integer
            minimum: 1
      responses:
        "204":
          description: No Content
components:
  schemas:
    Post:
      type: object
      required: [id, title]
      properties:
        id:
          type: integer
          minimum: 1
        title:
          type: string
    CreatePost:
      type: object
      required: [title]
      properties:
        title:
          type: string
`

const SPEC_WITH_RESPONSES = `
openapi: 3.1.0
info:
  title: Test API
  version: 1.0.0
paths:
  /posts:
    get:
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Post"
        "404":
          $ref: "#/components/responses/NotFound"
components:
  schemas:
    Post:
      type: object
      properties:
        id:
          type: integer
    ErrorResponse:
      type: object
      properties:
        message:
          type: string
  responses:
    NotFound:
      description: Not Found
      content:
        application/json:
          schema:
            $ref: "#/components/schemas/ErrorResponse"
  parameters:
    Limit:
      name: limit
      in: query
      schema:
        type: integer
`

const ZOD_HANDLERS = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
  .input(
    z.object({
      limit: z
        .preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1).max(100),
        )
        .exactOptional(),
    }),
  )
  .output(z.array(PostSchema))
  .handler(async ({ input }) => {})

export const postPosts = os
  .meta(openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }))
  .input(CreatePostSchema)
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const deletePostsPostId = os
  .meta(
    openapi({
      method: 'DELETE',
      path: '/posts/{postId}',
      operationId: 'deletePost',
      successStatus: 204,
    }),
  )
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .handler(async ({ input }) => {})
`

const cwd = process.cwd()

beforeEach(() => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wakusei-core-')))
  fs.writeFileSync(path.join(dir, 'openapi.yaml'), SPEC)
  fs.writeFileSync(path.join(dir, 'responses.yaml'), SPEC_WITH_RESPONSES)
  process.chdir(dir)
})

afterEach(() => {
  const dir = process.cwd()
  process.chdir(cwd)
  fs.rmSync(dir, { recursive: true, force: true })
})

async function generate(config: { readonly [k: string]: unknown }) {
  const parsed = await Effect.runPromise(
    parseConfig({ input: 'openapi.yaml', mode: 'server', output: '.', ...config }),
  )
  return Effect.runPromise(Effect.provide(orpc(parsed), NodeFileSystem.layer))
}

function read(file: string) {
  return fs.readFileSync(file, 'utf8')
}

function listFiles(dir: string) {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((entry) => fs.statSync(path.join(dir, entry)).isFile())
    .map((entry) => entry.replaceAll('\\', '/'))
    .toSorted()
}

describe('server mode', () => {
  it('writes zod handlers with coerced parameters, and the components they import', async () => {
    await generate({ schema: 'zod' })
    expect(listFiles('src')).toStrictEqual([
      'components/index.ts',
      'handlers/index.ts',
      'handlers/posts.ts',
    ])
    expect(read('src/handlers/posts.ts')).toBe(ZOD_HANDLERS)
    expect(read('src/handlers/index.ts')).toBe("export * from './posts'\n")
    expect(read('src/components/index.ts')).toBe(`import * as z from 'zod'

export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })

export type Post = z.infer<typeof PostSchema>

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePost = z.infer<typeof CreatePostSchema>
`)
  })

  it('writes valibot handlers', async () => {
    await generate({ schema: 'valibot' })
    expect(read('src/handlers/posts.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'
import { CreatePostSchema, PostSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
  .input(
    v.object({
      limit: v.optional(
        v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\\d*)$/),
          v.metadata({ type: 'integer', minimum: 1, maximum: 100 }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(1),
          v.maxValue(100),
        ),
      ),
    }),
  )
  .output(v.array(PostSchema))
  .handler(async ({ input }) => {})

export const postPosts = os
  .meta(openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }))
  .input(CreatePostSchema)
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
  .input(
    v.object({
      postId: v.pipe(
        v.string(),
        v.regex(/^-?(?:0|[1-9]\\d*)$/),
        v.metadata({ type: 'integer', minimum: 1 }),
        v.transform((input) => globalThis.Number(input)),
        v.number(),
        v.safeInteger(),
        v.minValue(1),
      ),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const deletePostsPostId = os
  .meta(
    openapi({
      method: 'DELETE',
      path: '/posts/{postId}',
      operationId: 'deletePost',
      successStatus: 204,
    }),
  )
  .input(
    v.object({
      postId: v.pipe(
        v.string(),
        v.regex(/^-?(?:0|[1-9]\\d*)$/),
        v.metadata({ type: 'integer', minimum: 1 }),
        v.transform((input) => globalThis.Number(input)),
        v.number(),
        v.safeInteger(),
        v.minValue(1),
      ),
    }),
  )
  .handler(async ({ input }) => {})
`)
  })

  it('writes arktype handlers, marking an optional parameter in its key', async () => {
    await generate({ schema: 'arktype' })
    expect(read('src/handlers/posts.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { type } from 'arktype'
import { CreatePostSchema, PostSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
  .input(
    type({
      'limit?': type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1 & number.integer <= 100'),
    }),
  )
  .output(type(PostSchema).array())
  .handler(async ({ input }) => {})

export const postPosts = os
  .meta(openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }))
  .input(CreatePostSchema)
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
  .input(
    type({
      postId: type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1'),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const deletePostsPostId = os
  .meta(
    openapi({
      method: 'DELETE',
      path: '/posts/{postId}',
      operationId: 'deletePost',
      successStatus: 204,
    }),
  )
  .input(
    type({
      postId: type('string')
        .pipe((data, ctx) => {
          const value = /^-?(?:0|[1-9]\\d*)$/.test(data)
            ? globalThis.Number(data)
            : globalThis.Number.NaN
          return globalThis.Number.isSafeInteger(value) ? value : ctx.error('an integer')
        })
        .to('number.integer >= 1'),
    }),
  )
  .handler(async ({ input }) => {})
`)
  })

  it('prepends prefix to every route path', async () => {
    await generate({ prefix: '/api/v1' })
    expect(
      [...read('src/handlers/posts.ts').matchAll(/path: '([^']*)'/gu)].map((match) => match[1]),
    ).toStrictEqual([
      '/api/v1/posts',
      '/api/v1/posts',
      '/api/v1/posts/{postId}',
      '/api/v1/posts/{postId}',
    ])
  })

  it('resolves every output against config.output', async () => {
    await generate({ output: 'gen' })
    expect(listFiles('gen')).toStrictEqual([
      'src/components/index.ts',
      'src/handlers/index.ts',
      'src/handlers/posts.ts',
    ])
  })

  it('removes handler files no resource maps to any more', async () => {
    fs.mkdirSync('src/handlers', { recursive: true })
    fs.writeFileSync('src/handlers/users.ts', 'export const getUsers = 1\n')
    await generate({})
    expect(listFiles('src/handlers')).toStrictEqual(['index.ts', 'posts.ts'])
  })
})

describe('handler file names', () => {
  const KEBAB_SPEC = `
openapi: 3.1.0
info:
  title: Example
  version: 1.0.0
paths:
  /realTimeEvents:
    get:
      responses:
        "200":
          description: OK
  /user_profiles/{id}:
    get:
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        "200":
          description: OK
  /userAPIKeys:
    get:
      responses:
        "200":
          description: OK
`

  beforeEach(() => {
    fs.writeFileSync('kebab.yaml', KEBAB_SPEC)
  })

  it('names each handler file after the first path segment in kebab case', async () => {
    await generate({ input: 'kebab.yaml' })
    expect(listFiles('src/handlers')).toStrictEqual([
      'index.ts',
      'real-time-events.ts',
      'user-api-keys.ts',
      'user-profiles.ts',
    ])
    expect(read('src/handlers/index.ts')).toBe(
      "export * from './real-time-events'\nexport * from './user-api-keys'\nexport * from './user-profiles'\n",
    )
    expect(read('src/handlers/real-time-events.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getRealTimeEvents = os
  .meta(openapi({ method: 'GET', path: '/realTimeEvents' }))
  .handler(async () => {})
`)
  })

  it('keeps an implementation in a kebab-case file on a re-run', async () => {
    await generate({ input: 'kebab.yaml' })
    fs.writeFileSync(
      'src/handlers/real-time-events.ts',
      read('src/handlers/real-time-events.ts').replace(
        'async () => {}',
        'async () => {\n    return []\n  }',
      ),
    )
    await generate({ input: 'kebab.yaml' })
    expect(read('src/handlers/real-time-events.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getRealTimeEvents = os
  .meta(openapi({ method: 'GET', path: '/realTimeEvents' }))
  .handler(async () => {
    return []
  })
`)
    expect(listFiles('src/handlers')).toStrictEqual([
      'index.ts',
      'real-time-events.ts',
      'user-api-keys.ts',
      'user-profiles.ts',
    ])
  })

  it('merges into an existing file named in another case, keeping its name', async () => {
    fs.mkdirSync('src/handlers', { recursive: true })
    fs.writeFileSync(
      'src/handlers/realTimeEvents.ts',
      "export const getRealTimeEvents = os.handler(async ({ input }) => {\n  return 'kept'\n})\n",
    )
    fs.writeFileSync(
      'src/handlers/user_profiles.ts',
      "export const getUserProfilesId = os.handler(async ({ input }) => {\n  return 'kept'\n})\n",
    )
    await generate({ input: 'kebab.yaml' })
    expect(listFiles('src/handlers')).toStrictEqual([
      'index.ts',
      'realTimeEvents.ts',
      'user-api-keys.ts',
      'user_profiles.ts',
    ])
    expect(read('src/handlers/realTimeEvents.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getRealTimeEvents = os
  .meta(openapi({ method: 'GET', path: '/realTimeEvents' }))
  .handler(async () => {
    return 'kept'
  })
`)
    expect(read('src/handlers/user_profiles.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const getUserProfilesId = os
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => {
    return 'kept'
  })
`)
    expect(read('src/handlers/index.ts')).toBe(
      "export * from './realTimeEvents'\nexport * from './user-api-keys'\nexport * from './user_profiles'\n",
    )
  })

  it('reserves index for the barrel and keeps letters of any script', async () => {
    fs.writeFileSync(
      'kebab.yaml',
      KEBAB_SPEC.replace(
        'paths:\n',
        'paths:\n  /Index:\n    get:\n      responses:\n        "200":\n          description: OK\n  /ユーザー:\n    get:\n      responses:\n        "200":\n          description: OK\n  /café:\n    get:\n      responses:\n        "200":\n          description: OK\n  /नमस्ते:\n    get:\n      responses:\n        "200":\n          description: OK\n',
      ),
    )
    await generate({ input: 'kebab.yaml' })
    expect(listFiles('src/handlers')).toStrictEqual([
      'café.ts',
      'index-resource.ts',
      'index.ts',
      'real-time-events.ts',
      'user-api-keys.ts',
      'user-profiles.ts',
      'नमस्ते.ts',
      'ユーザー.ts',
    ])
    expect(read('src/handlers/index.ts')).toBe(`export * from './café'
export * from './index-resource'
export * from './real-time-events'
export * from './user-api-keys'
export * from './user-profiles'
export * from './नमस्ते'
export * from './ユーザー'
`)
  })

  it('hands an existing file to one group only, and keeps a second file of a group', async () => {
    fs.writeFileSync(
      'kebab.yaml',
      KEBAB_SPEC.replace(
        'paths:\n',
        'paths:\n  /ab_c:\n    get:\n      responses:\n        "200":\n          description: OK\n  /a_bc:\n    get:\n      responses:\n        "200":\n          description: OK\n',
      ),
    )
    fs.mkdirSync('src/handlers', { recursive: true })
    // Procedures of their own, whose bodies say which file went to which group.
    fs.writeFileSync('src/handlers/ab_c.ts', "export const getAbC = os.handler(() => 'ab_c')\n")
    fs.writeFileSync('src/handlers/a_bc.ts', "export const getABc = os.handler(() => 'a_bc')\n")
    fs.writeFileSync(
      'src/handlers/realTimeEvents.ts',
      'export const getRealTimeEvents = os.handler(() => 1)\n',
    )
    fs.writeFileSync('src/handlers/real_time_events.ts', "export const helper = 'kept'\n")
    await generate({ input: 'kebab.yaml' })
    const files = listFiles('src/handlers')
    expect(files).toStrictEqual([
      'a_bc.ts',
      'ab_c.ts',
      'index.ts',
      'realTimeEvents.ts',
      'real_time_events.ts',
      'user-api-keys.ts',
      'user-profiles.ts',
    ])
    expect(read('src/handlers/ab_c.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getAbC = os.meta(openapi({ method: 'GET', path: '/ab_c' })).handler(() => 'ab_c')
`)
    expect(read('src/handlers/a_bc.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getABc = os.meta(openapi({ method: 'GET', path: '/a_bc' })).handler(() => 'a_bc')
`)
    expect(read('src/handlers/real_time_events.ts')).toBe("export const helper = 'kept'\n")
    const barrel = read('src/handlers/index.ts').split('\n').filter(Boolean)
    expect(barrel).toHaveLength(new Set(barrel).size)
    expect(barrel).toStrictEqual([
      "export * from './a_bc'",
      "export * from './ab_c'",
      "export * from './realTimeEvents'",
      "export * from './user-api-keys'",
      "export * from './user-profiles'",
    ])
  })

  it('gives a file that differs only in case to its own resource first', async () => {
    fs.writeFileSync(
      'kebab.yaml',
      KEBAB_SPEC.replace(
        'paths:\n',
        'paths:\n  /a_bc:\n    get:\n      responses:\n        "200":\n          description: OK\n  /ABC:\n    get:\n      responses:\n        "200":\n          description: OK\n  /Index:\n    get:\n      responses:\n        "200":\n          description: OK\n',
      ),
    )
    fs.mkdirSync('src/handlers', { recursive: true })
    fs.writeFileSync('src/handlers/ABC.ts', "export const helper = 'kept ABC'\n")
    fs.writeFileSync('src/handlers/Index.ts', "export const helper2 = 'kept Index'\n")
    await generate({ input: 'kebab.yaml' })
    const files = listFiles('src/handlers')
    expect(files).toStrictEqual([
      'ABC.ts',
      'Index.ts',
      'a-bc.ts',
      'index.ts',
      'real-time-events.ts',
      'user-api-keys.ts',
      'user-profiles.ts',
    ])
    expect(read('src/handlers/ABC.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const helper = 'kept ABC'

export const getABC = os.meta(openapi({ method: 'GET', path: '/ABC' })).handler(async () => {})
`)
    expect(read('src/handlers/Index.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const helper2 = 'kept Index'

export const getIndex = os.meta(openapi({ method: 'GET', path: '/Index' })).handler(async () => {})
`)
  })

  describe('two existing files of one resource', () => {
    const FOLDED_SPEC = KEBAB_SPEC.replace(
      'paths:\n',
      'paths:\n  /userProfiles:\n    get:\n      responses:\n        "200":\n          description: OK\n',
    )
    const LIST = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { db } from '../db'

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async ({ input }) => {
    return db.profiles.findMany()
  })
`
    const FIND = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { db, cache } from '../db'
import { auth } from '../middleware'
import { unused } from '../unused'

export const getUserProfilesId = os
  .use(auth)
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => {
    // by id
    return cache.get(input.id) ?? db.profiles.find(input.id)
  })
  .callable()
`

    beforeEach(() => {
      fs.writeFileSync('kebab.yaml', FOLDED_SPEC)
      fs.mkdirSync('src/handlers', { recursive: true })
    })

    it('carries the implementations of the second file into the first, and deletes it', async () => {
      fs.writeFileSync('src/handlers/userProfiles.ts', LIST)
      fs.writeFileSync('src/handlers/user_profiles.ts', FIND)
      await generate({ input: 'kebab.yaml' })
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'userProfiles.ts',
      ])
      expect(read('src/handlers/userProfiles.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { db } from '../db'
import { cache } from '../db'
import { auth } from '../middleware'

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async () => {
    return db.profiles.findMany()
  })

export const getUserProfilesId = os
  .use(auth)
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => {
    // by id
    return cache.get(input.id) ?? db.profiles.find(input.id)
  })
  .callable()
`)
      expect(read('src/handlers/index.ts')).toBe(
        "export * from './real-time-events'\nexport * from './user-api-keys'\nexport * from './userProfiles'\n",
      )
      const first = read('src/handlers/userProfiles.ts')
      await generate({ input: 'kebab.yaml' })
      expect(read('src/handlers/userProfiles.ts')).toBe(first)
    })

    it('carries a handler written with the errors an earlier run wrote, which it does not repeat', async () => {
      fs.writeFileSync(
        'kebab.yaml',
        FOLDED_SPEC.replace(
          '        "200":\n          description: OK\n  /userAPIKeys:',
          '        "200":\n          description: OK\n        "404":\n          description: No such profile\n  /userAPIKeys:',
        ),
      )
      fs.writeFileSync('src/handlers/userProfiles.ts', LIST)
      fs.writeFileSync(
        'src/handlers/user_profiles.ts',
        FIND.replace(
          '  .input(z.object({ id: z.string() }))\n',
          "  .input(z.object({ id: z.string() }))\n  .errors({ NOT_FOUND: { message: 'Missing' } })\n",
        ),
      )
      await generate({ input: 'kebab.yaml' })
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'userProfiles.ts',
      ])
      expect(read('src/handlers/userProfiles.ts').split('\n\n').at(-1)).toBe(
        `export const getUserProfilesId = os
  .use(auth)
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .errors({ NOT_FOUND: { message: 'No such profile' } })
  .handler(async ({ input }) => {
    // by id
    return cache.get(input.id) ?? db.profiles.find(input.id)
  })
  .callable()
`,
      )
    })

    it("carries the errors an earlier run wrote, which the document no longer gives, as the user's", async () => {
      fs.writeFileSync('src/handlers/userProfiles.ts', LIST)
      // A stub as a run wrote it while the document gave the route a 404.
      fs.writeFileSync(
        'src/handlers/user_profiles.ts',
        `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getUserProfilesId = os
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .errors({ NOT_FOUND: { message: 'No such profile' } })
  .handler(async ({ input }) => {})
`,
      )
      await generate({ input: 'kebab.yaml' })
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'userProfiles.ts',
      ])
      expect(read('src/handlers/userProfiles.ts').split('\n\n').at(-1)).toBe(
        `export const getUserProfilesId = os
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .errors({ NOT_FOUND: { message: 'No such profile' } })
  .handler(async ({ input }) => {})
`,
      )
    })

    it('deletes a second file that holds stubs alone', async () => {
      fs.writeFileSync('src/handlers/userProfiles.ts', LIST)
      fs.writeFileSync(
        'src/handlers/user_profiles.ts',
        "import { os } from '@orpc/server'\nimport { openapi } from '@orpc/openapi'\n\nexport const getUserProfilesId = os.handler(async ({ input }) => {})\n",
      )
      await generate({ input: 'kebab.yaml' })
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'userProfiles.ts',
      ])
      expect(read('src/handlers/userProfiles.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { db } from '../db'

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async () => {
    return db.profiles.findMany()
  })

export const getUserProfilesId = os
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => {})
`)
    })

    it('keeps a second file whose procedure the first implements otherwise', async () => {
      fs.writeFileSync('src/handlers/userProfiles.ts', LIST)
      const other = LIST.replace('findMany()', 'findOthers()')
      fs.writeFileSync('src/handlers/user_profiles.ts', `${FIND}\n${other.split('\n\n')[1]}`)
      await generate({ input: 'kebab.yaml' })
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'userProfiles.ts',
        'user_profiles.ts',
      ])
      expect(read('src/handlers/user_profiles.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { db, cache } from '../db'
import { auth } from '../middleware'
import { unused } from '../unused'

export const getUserProfilesId = os
  .use(auth)
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => {
    // by id
    return cache.get(input.id) ?? db.profiles.find(input.id)
  })
  .callable()

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async ({ input }) => {
    return db.profiles.findOthers()
  })
`)
      const merged = read('src/handlers/userProfiles.ts')
      expect(merged).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { db } from '../db'
import { cache } from '../db'
import { auth } from '../middleware'

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async () => {
    return db.profiles.findMany()
  })

export const getUserProfilesId = os
  .use(auth)
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => {
    // by id
    return cache.get(input.id) ?? db.profiles.find(input.id)
  })
  .callable()
`)
      expect(read('src/handlers/index.ts')).toBe(`export * from './real-time-events'
export * from './user-api-keys'
export * from './userProfiles'
`)
    })

    it('keeps what each handler reads when the two files import one name from two modules', async () => {
      fs.writeFileSync(
        'src/handlers/userProfiles.ts',
        `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { read } from '../list'

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async () => read())
`,
      )
      fs.writeFileSync(
        'src/handlers/user_profiles.ts',
        `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { read } from '../summary'

export const getUserProfilesId = os
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => read(input.id))
`,
      )
      await generate({ input: 'kebab.yaml' })
      const first = read('src/handlers/userProfiles.ts')
      expect(first).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { read } from '../list'
import { read as read2 } from '../summary'

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async () => read())

export const getUserProfilesId = os
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => read2(input.id))
`)
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'userProfiles.ts',
      ])
      await generate({ input: 'kebab.yaml' })
      expect(read('src/handlers/userProfiles.ts')).toBe(first)
    })

    it('fails before it writes a file when a handler cannot keep what a name it reads is', async () => {
      fs.writeFileSync('src/handlers/userProfiles.ts', LIST.replace("'../db'", "'../list'"))
      const second = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import { db } from '../summary'

export const getUserProfilesId = os
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .handler(async ({ input }) => [1].map((db) => db).concat(db.find(input.id)))
`
      fs.writeFileSync('src/handlers/user_profiles.ts', second)
      const parsed = await Effect.runPromise(
        parseConfig({ input: 'kebab.yaml', mode: 'server', output: '.' }),
      )
      const error = await Effect.runPromise(
        Effect.flip(Effect.provide(orpc(parsed), NodeFileSystem.layer)),
      )
      expect(error).toStrictEqual(
        new HandlerMergeError({
          message:
            'cannot carry a handler into the file of its resource without a name it reads changing what it is; rename the import or move the handler by hand, then run again:\n  user_profiles.ts → userProfiles.ts: getUserProfilesId reads db',
        }),
      )
      expect(read('src/handlers/userProfiles.ts')).toBe(LIST.replace("'../db'", "'../list'"))
      expect(read('src/handlers/user_profiles.ts')).toBe(second)
      expect(fs.existsSync('src/handlers/index.ts')).toBe(false)
    })

    it('keeps a second file that holds a statement that is no procedure', async () => {
      fs.writeFileSync('src/handlers/userProfiles.ts', LIST)
      fs.writeFileSync('src/handlers/user_profiles.ts', `${FIND}\nconst TTL = 60\n`)
      await generate({ input: 'kebab.yaml' })
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'userProfiles.ts',
        'user_profiles.ts',
      ])
      expect(read('src/handlers/user_profiles.ts')).toBe(`${FIND}\nconst TTL = 60\n`)
      expect(read('src/handlers/userProfiles.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { db } from '../db'
import { cache } from '../db'
import { auth } from '../middleware'

export const getUserProfiles = os
  .meta(openapi({ method: 'GET', path: '/userProfiles' }))
  .handler(async () => {
    return db.profiles.findMany()
  })

export const getUserProfilesId = os
  .use(auth)
  .meta(openapi({ method: 'GET', path: '/user_profiles/{id}' }))
  .input(z.object({ id: z.string() }))
  .handler(async ({ input }) => {
    // by id
    return cache.get(input.id) ?? db.profiles.find(input.id)
  })
  .callable()
`)
    })

    it('keeps both files as they are while the first does not parse', async () => {
      fs.writeFileSync('src/handlers/userProfiles.ts', 'export const = ;\n')
      fs.writeFileSync('src/handlers/user_profiles.ts', FIND)
      const parsed = await Effect.runPromise(
        parseConfig({ input: 'kebab.yaml', mode: 'server', output: '.' }),
      )
      const error = await Effect.runPromise(
        Effect.flip(Effect.provide(orpc(parsed), NodeFileSystem.layer)),
      )
      expect(error._tag).toBe('FormatError')
      expect(read('src/handlers/userProfiles.ts')).toBe('export const = ;\n')
      expect(read('src/handlers/user_profiles.ts')).toBe(FIND)
    })

    it('carries the implementations in contract mode, from a file with an os of its own', async () => {
      await generate({ input: 'kebab.yaml', mode: 'contract', template: {} })
      const own = read('src/handlers/user-profiles.ts')
      // Written before the stubs imported the os of src/index.ts.
      fs.writeFileSync(
        'src/handlers/user_profiles.ts',
        "import { implement } from '@orpc/server'\nimport { contract } from '../contract'\nimport { db } from '../db'\n\nconst os = implement(contract)\n\nexport const getUserProfilesId = os.getUserProfilesId.handler(async ({ input }) => {\n  return db.find(input.id)\n})\n",
      )
      await generate({ input: 'kebab.yaml', mode: 'contract', template: {} })
      expect(listFiles('src/handlers')).toStrictEqual([
        'index.ts',
        'real-time-events.ts',
        'user-api-keys.ts',
        'user-profiles.ts',
      ])
      expect(read('src/handlers/user-profiles.ts')).toBe(
        own
          .replace(
            "import { os } from '..'\n",
            "import { os } from '..'\nimport { db } from '../db'\n",
          )
          .replace(
            '\nexport const getUserProfilesId = os.getUserProfilesId.handler(async ({ input }) => {})',
            '\n\nexport const getUserProfilesId = os.getUserProfilesId.handler(async ({ input }) => {\n  return db.find(input.id)\n})',
          ),
      )
    })
  })

  it('regenerates a file renamed by hand in place', async () => {
    await generate({ input: 'kebab.yaml', mode: 'contract', template: {} })
    fs.renameSync('src/handlers/real-time-events.ts', 'src/handlers/RealTime_Events.ts')
    await generate({ input: 'kebab.yaml', mode: 'contract', template: {} })
    expect(listFiles('src/handlers')).toStrictEqual([
      'RealTime_Events.ts',
      'index.ts',
      'user-api-keys.ts',
      'user-profiles.ts',
    ])
    expect(read('src/handlers/RealTime_Events.ts')).toBe(`import { os } from '..'

export const getRealTimeEvents = os.getRealTimeEvents.handler(async () => {})
`)
  })
})

describe('contract mode', () => {
  it('imports the form of a component a request reads, which the schemas declare (#216)', async () => {
    fs.writeFileSync(
      'pets.yaml',
      `openapi: 3.1.0
info: { title: Pets, version: '1' }
paths:
  /pets:
    post:
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/Pet' }
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
components:
  schemas:
    Pet:
      type: object
      required: [id, name]
      properties:
        id: { type: string, readOnly: true }
        name: { type: string }
`,
    )
    await generate({ input: 'pets.yaml', mode: 'contract', components: {} })
    expect(read('src/contract.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import { PetRequestSchema, PetSchema } from './components'

export const contract = {
  postPets: oc
    .meta(openapi({ method: 'POST', path: '/pets' }))
    .input(PetRequestSchema)
    .output(PetSchema),
} as const
`)
    expect(read('src/components/index.ts').split('\n').slice(6, 11)).toStrictEqual([
      'export const PetRequestSchema = z.object({',
      '  id: z.string().meta({ readOnly: true }).exactOptional(),',
      '  name: z.string(),',
      '})',
      '',
    ])
  })

  it('writes the contract with the schemas in it, and no handlers without template', async () => {
    await generate({ mode: 'contract' })
    expect(listFiles('src')).toStrictEqual(['contract.ts'])
    expect(read('src/contract.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })

export type Post = z.infer<typeof PostSchema>

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePost = z.infer<typeof CreatePostSchema>

export const contract = {
  getPosts: oc
    .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
    .input(
      z.object({
        limit: z
          .preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1).max(100),
          )
          .exactOptional(),
      }),
    )
    .output(z.array(PostSchema)),
  postPosts: oc
    .meta(
      openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }),
    )
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
    .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(PostSchema),
  deletePostsPostId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/posts/{postId}',
        operationId: 'deletePost',
        successStatus: 204,
      }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    ),
} as const
`)
  })

  it('imports the schemas from their own module once components is set', async () => {
    await generate({ mode: 'contract', components: {} })
    expect(listFiles('src')).toStrictEqual(['components/index.ts', 'contract.ts'])
    expect(read('src/contract.ts').split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from './components'",
    )
    expect(read('src/contract.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from './components'

export const contract = {
  getPosts: oc
    .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
    .input(
      z.object({
        limit: z
          .preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1).max(100),
          )
          .exactOptional(),
      }),
    )
    .output(z.array(PostSchema)),
  postPosts: oc
    .meta(
      openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }),
    )
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
    .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(PostSchema),
  deletePostsPostId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/posts/{postId}',
        operationId: 'deletePost',
        successStatus: 204,
      }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    ),
} as const
`)
  })

  it('writes the schemas alone into the contract for a document with no operation', async () => {
    fs.writeFileSync(
      'openapi.yaml',
      'openapi: 3.1.0\ninfo:\n  title: Schemas\n  version: 1.0.0\npaths: {}\ncomponents:\n  schemas:\n    Tag:\n      type: string\n',
    )
    await generate({ mode: 'contract' })
    expect(listFiles('src')).toStrictEqual(['contract.ts'])
    expect(read('src/contract.ts')).toBe(`import * as z from 'zod'

export const TagSchema = z.string()

export type Tag = z.infer<typeof TagSchema>
`)
  })

  it('declares the schema of a file two places use, which bundling keeps in one of them', async () => {
    fs.writeFileSync(
      'openapi.yaml',
      `openapi: 3.1.0
info: { title: Pets, version: '1' }
paths:
  /pets:
    post:
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: './Pet.yaml' } } }
      responses:
        '200':
          description: The pet
          content: { application/json: { schema: { $ref: './Pet.yaml' } } }
`,
    )
    fs.writeFileSync(
      'Pet.yaml',
      'type: object\nrequired: [name]\nproperties: { name: { type: string } }\n',
    )
    await generate({ mode: 'contract', output: 'output.ts' })
    expect(read('output.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const PathsPetsPostRequestBodyContentApplicationJsonSchema = z.object({ name: z.string() })

export type PathsPetsPostRequestBodyContentApplicationJson = z.infer<
  typeof PathsPetsPostRequestBodyContentApplicationJsonSchema
>

export const contract = {
  postPets: oc
    .meta(openapi({ method: 'POST', path: '/pets', successDescription: 'The pet' }))
    .input(PathsPetsPostRequestBodyContentApplicationJsonSchema)
    .output(PathsPetsPostRequestBodyContentApplicationJsonSchema),
} as const
`)
  })

  it('writes handler stubs implementing the contract from the os of src/index.ts, which it writes', async () => {
    await generate({ mode: 'contract', template: {} })
    expect(read('src/index.ts')).toBe(`import { implement } from '@orpc/server'
import { contract } from './contract'

export const os = implement(contract)
`)
    expect(read('src/handlers/posts.ts')).toBe(`import { os } from '..'

export const getPosts = os.getPosts.handler(async ({ input }) => {})
export const postPosts = os.postPosts.handler(async ({ input }) => {})
export const getPostsPostId = os.getPostsPostId.handler(async ({ input }) => {})
export const deletePostsPostId = os.deletePostsPostId.handler(async ({ input }) => {})
`)
    expect(read('src/handlers/index.ts')).toBe("export * from './posts'\n")
  })

  it('imports the contract into src/index.ts under pathAlias, as the client does', async () => {
    await generate({ mode: 'contract', template: {}, client: {}, pathAlias: '@/' })
    expect([
      read('src/index.ts').split('\n')[1],
      read('src/handlers/posts.ts').split('\n')[0],
      read('src/lib/client.ts').split('\n')[4],
    ]).toStrictEqual([
      "import { contract } from '@/contract'",
      "import { os } from '..'",
      "import { contract } from '@/contract'",
    ])
  })

  it('rewrites the relative import of the contract a stub file holds once pathAlias is set', async () => {
    // A src/index.ts of the user's that exports no os: each stub file has its own.
    fs.mkdirSync('src')
    fs.writeFileSync('src/index.ts', 'export {}\n')
    await generate({ mode: 'contract', template: {} })
    fs.writeFileSync(
      'src/handlers/posts.ts',
      read('src/handlers/posts.ts')
        .replace(
          "import { contract } from '../contract'",
          "import { contract, type Contract } from '../contract'",
        )
        .replace(
          'export const getPosts = os.getPosts.handler(async ({ input }) => {})',
          "export const getPosts = os.getPosts.handler(async ({ input }): Promise<Contract['getPosts']> => {\n  return []\n})",
        ),
    )
    await generate({ mode: 'contract', template: {}, pathAlias: '@/' })
    expect(read('src/handlers/posts.ts').split('\n').slice(0, 8)).toStrictEqual([
      "import { implement } from '@orpc/server'",
      "import { contract } from '@/contract'",
      "import { type Contract } from '../contract'",
      '',
      'const os = implement(contract)',
      '',
      "export const getPosts = os.getPosts.handler(async ({ input }): Promise<Contract['getPosts']> => {",
      '  return []',
    ])
  })

  it('writes the handler stubs to template.output', async () => {
    await generate({ mode: 'contract', template: { output: 'src/controllers' } })
    expect(listFiles('src')).toStrictEqual([
      'contract.ts',
      'controllers/index.ts',
      'controllers/posts.ts',
      'index.ts',
    ])
    expect(read('src/controllers/posts.ts').split('\n')[0]).toBe("import { os } from '..'")
  })

  it('leaves src/index.ts to the user once written: their code stays beside the os the stubs import', async () => {
    await generate({ mode: 'contract', template: {} })
    const mine = `import { implement, ORPCError } from '@orpc/server'
import { contract } from './contract'

export const os = implement(contract).$context<{ user?: string }>()

export const authed = os.use(async ({ context, next }) => {
  if (context.user === undefined) throw new ORPCError('UNAUTHORIZED')
  return next({ context: { user: context.user } })
})

if (import.meta.main) {
  import('./handlers').then((handlers) => serve(os.router(handlers)))
}
`
    fs.writeFileSync('src/index.ts', mine)
    await generate({ mode: 'contract', template: {} })
    expect(read('src/index.ts')).toBe(mine)
    expect(read('src/handlers/posts.ts').split('\n').slice(0, 3)).toStrictEqual([
      "import { os } from '..'",
      '',
      'export const getPosts = os.getPosts.handler(async ({ input }) => {})',
    ])
  })

  it('gives each stub file its own os while src/index.ts exports none, and leaves the file be', async () => {
    fs.mkdirSync('src')
    const mine = "import * as router from './handlers'\n\nexport { router }\n"
    fs.writeFileSync('src/index.ts', mine)
    await generate({ mode: 'contract', template: {} })
    expect(read('src/index.ts')).toBe(mine)
    expect(read('src/handlers/posts.ts').split('\n').slice(0, 5)).toStrictEqual([
      "import { implement } from '@orpc/server'",
      "import { contract } from '../contract'",
      '',
      'const os = implement(contract)',
      '',
    ])
  })

  it('shares the os src/index.ts re-exports', async () => {
    fs.mkdirSync('src')
    fs.writeFileSync('src/index.ts', "export { os } from './orpc'\n")
    await generate({ mode: 'contract', template: {} })
    expect(read('src/index.ts')).toBe("export { os } from './orpc'\n")
    expect(read('src/handlers/posts.ts').split('\n')[0]).toBe("import { os } from '..'")
  })

  it('shares no implementer while src/index.ts does not parse, and leaves it as it is', async () => {
    fs.mkdirSync('src')
    fs.writeFileSync('src/index.ts', 'export const os =\n')
    await generate({ mode: 'contract', template: {} })
    expect(read('src/index.ts')).toBe('export const os =\n')
    expect(read('src/handlers/posts.ts').split('\n')[3]).toBe('const os = implement(contract)')
  })

  it("takes the os of src/index.ts into a stub file that has the generator's own, keeping its handlers", async () => {
    // Stub files written while src/index.ts exported no os.
    fs.mkdirSync('src')
    fs.writeFileSync('src/index.ts', 'export {}\n')
    await generate({ mode: 'contract', template: {} })
    fs.writeFileSync(
      'src/handlers/posts.ts',
      read('src/handlers/posts.ts').replace(
        'export const getPosts = os.getPosts.handler(async ({ input }) => {})',
        'export const getPosts = os.getPosts.handler(async ({ input }) => {\n  return []\n})',
      ),
    )
    fs.writeFileSync(
      'src/index.ts',
      "import { implement } from '@orpc/server'\nimport { contract } from './contract'\n\nexport const os = implement(contract)\n",
    )
    await generate({ mode: 'contract', template: {} })
    expect(read('src/handlers/posts.ts').split('\n').slice(0, 8)).toStrictEqual([
      "import { os } from '..'",
      '',
      'export const getPosts = os.getPosts.handler(async ({ input }) => {',
      '  return []',
      '})',
      '',
      'export const postPosts = os.postPosts.handler(async ({ input }) => {})',
      '',
    ])
  })

  it('keeps the os a stub file declares when the user changed it, and imports none', async () => {
    fs.mkdirSync('src')
    fs.writeFileSync('src/index.ts', 'export {}\n')
    await generate({ mode: 'contract', template: {} })
    fs.writeFileSync(
      'src/handlers/posts.ts',
      read('src/handlers/posts.ts').replace(
        'const os = implement(contract)',
        'const os = implement(contract).$context<{ user: string }>()',
      ),
    )
    fs.rmSync('src/index.ts')
    await generate({ mode: 'contract', template: {} })
    expect(read('src/index.ts').split('\n').at(-2)).toBe('export const os = implement(contract)')
    expect(read('src/handlers/posts.ts').split('\n').slice(0, 5)).toStrictEqual([
      "import { implement } from '@orpc/server'",
      "import { contract } from '../contract'",
      '',
      'const os = implement(contract).$context<{ user: string }>()',
      '',
    ])
  })

  it('writes no index.ts outside the output: stubs written to the output itself have their own os', async () => {
    await generate({ mode: 'contract', output: 'api', template: { output: '.' } })
    expect(fs.existsSync('index.ts')).toBe(false)
    expect(read('api/posts.ts').split('\n').slice(0, 4)).toStrictEqual([
      "import { implement } from '@orpc/server'",
      "import { contract } from './src/contract'",
      '',
      'const os = implement(contract)',
    ])
  })

  it('shares no implementer when the client is written to src/index.ts', async () => {
    await generate({ mode: 'contract', template: {}, client: { output: 'src/index.ts' } })
    expect(read('src/index.ts').split('\n')[0]).toBe(
      "import { createORPCClient } from '@orpc/client'",
    )
    expect(read('src/handlers/posts.ts').split('\n')[3]).toBe('const os = implement(contract)')
  })

  it('keeps an implemented handler and its middleware', async () => {
    await generate({ mode: 'contract', template: {} })
    fs.writeFileSync(
      'src/handlers/posts.ts',
      read('src/handlers/posts.ts').replace(
        'export const getPosts = os.getPosts.handler(async ({ input }) => {})',
        'export const getPosts = os.getPosts.use(auth).handler(async ({ input }) => {\n  return []\n})',
      ),
    )
    await generate({ mode: 'contract', template: {} })
    expect(read('src/handlers/posts.ts')).toBe(`import { os } from '..'

export const getPosts = os.getPosts.use(auth).handler(async ({ input }) => {
  return []
})

export const postPosts = os.postPosts.handler(async ({ input }) => {})

export const getPostsPostId = os.getPostsPostId.handler(async ({ input }) => {})

export const deletePostsPostId = os.deletePostsPostId.handler(async ({ input }) => {})
`)
  })
})

describe('client', () => {
  const header = `import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
`

  it('writes a client of the contract into src/lib, with no origin: the link takes that of the page', async () => {
    await generate({ mode: 'contract', client: {} })
    expect(listFiles('src')).toStrictEqual(['contract.ts', 'lib/client.ts'])
    expect(read('src/lib/client.ts')).toBe(`${header}import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract),
)
`)
  })

  it('reads the base URL from process.env and sends the credentials', async () => {
    await generate({
      mode: 'contract',
      client: { baseUrl: { env: 'API_URL', source: 'process.env' }, credentials: 'include' },
    })
    expect(read('src/lib/client.ts')).toBe(`${header}import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, {
    origin: process.env.API_URL!,
    fetch: (url, init) => globalThis.fetch(url, { ...init, credentials: 'include' }),
  }),
)
`)
  })

  it('exports the TanStack Query utils of the client with tanstack-query', async () => {
    await generate({ mode: 'contract', client: { 'tanstack-query': true } })
    expect(read('src/lib/client.ts'))
      .toBe(`${header}import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract),
)

export const orpc = createTanstackQueryUtils(client)
`)
  })

  it('writes no TanStack Query utils when tanstack-query is off', async () => {
    await generate({ mode: 'contract', client: { 'tanstack-query': false } })
    expect(read('src/lib/client.ts')).toBe(`import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract),
)
`)
  })

  it('reads the base URL from import.meta.env by default', async () => {
    await generate({ mode: 'contract', client: { baseUrl: { env: 'VITE_API_URL' } } })
    expect(read('src/lib/client.ts')).toBe(`import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, { origin: import.meta.env.VITE_API_URL! }),
)
`)
  })

  it('reads the base URL from an environment object a module exports', async () => {
    await generate({
      mode: 'contract',
      client: { baseUrl: { env: 'API_URL', import: '../env', name: 'config' } },
    })
    expect(read('src/lib/client.ts')).toBe(`${header}import { contract } from '../contract'
import { config } from '../env'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, { origin: config.API_URL }),
)
`)
  })

  it('writes the client to client.output, importing the contract under pathAlias', async () => {
    await generate({ mode: 'contract', pathAlias: '@/', client: { output: 'src/lib/api.ts' } })
    expect(read('src/lib/api.ts').split('\n')[4]).toBe("import { contract } from '@/contract'")
  })

  it('imports the contract of a single file relatively', async () => {
    await generate({ mode: 'contract', output: 'src/api.ts', client: {} })
    expect(listFiles('src')).toStrictEqual(['api.ts', 'lib/client.ts'])
    expect(read('src/lib/client.ts').split('\n')[4]).toBe("import { contract } from '../api'")
  })

  it('imports the contract by client.import from another package', async () => {
    fs.mkdirSync('web', { recursive: true })
    fs.writeFileSync('web/package.json', '{"name":"web"}')
    await generate({
      mode: 'contract',
      client: { output: 'web/src/client.ts', import: '@packages/api' },
    })
    expect(read('web/src/client.ts').split('\n')[4]).toBe(
      "import { contract } from '@packages/api'",
    )
  })

  it('writes no client for a document with no operation', async () => {
    fs.writeFileSync(
      'openapi.yaml',
      'openapi: 3.1.0\ninfo:\n  title: Empty\n  version: 1.0.0\npaths: {}\n',
    )
    await generate({ mode: 'contract', client: {} })
    expect(fs.existsSync('src/lib/client.ts')).toBe(false)
  })

  it('keeps what was written into the client, and writes what the config sets', async () => {
    await generate({ mode: 'contract', client: {} })
    fs.writeFileSync(
      'src/lib/client.ts',
      read('src/lib/client.ts')
        .replace(
          "import { createORPCClient } from '@orpc/client'",
          "// The client of the page.\nimport { createORPCClient, onError } from '@orpc/client'\nimport { token } from './auth'",
        )
        .replace(
          'new OpenAPILink(contract)',
          'new OpenAPILink(contract, {\n    // Sent with every request.\n    headers: () => ({ authorization: token() }),\n    interceptors: [onError(console.error)],\n  })',
        ),
    )
    await generate({
      mode: 'contract',
      client: { baseUrl: { env: 'API_URL', source: 'process.env' }, 'tanstack-query': true },
    })
    expect(read('src/lib/client.ts')).toBe(`// The client of the page.
import { createORPCClient, onError } from '@orpc/client'
import { token } from './auth'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from '../contract'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, {
    origin: process.env.API_URL!,
    // Sent with every request.
    headers: () => ({ authorization: token() }),
    interceptors: [onError(console.error)],
  }),
)

export const orpc = createTanstackQueryUtils(client)
`)
    const merged = read('src/lib/client.ts')
    await generate({
      mode: 'contract',
      client: { baseUrl: { env: 'API_URL', source: 'process.env' }, 'tanstack-query': true },
    })
    expect(read('src/lib/client.ts')).toBe(merged)
  })

  it('writes the client anew when the file no longer holds one', async () => {
    fs.mkdirSync('src/lib', { recursive: true })
    fs.writeFileSync('src/lib/client.ts', 'export const nothing = 1\n')
    await generate({ mode: 'contract', client: {} })
    expect(read('src/lib/client.ts')).toBe(`import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'
import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract),
)
`)
  })

  it('leaves a client that does not parse as it is', async () => {
    fs.mkdirSync('src/lib', { recursive: true })
    fs.writeFileSync('src/lib/client.ts', 'export const client = createORPCClient(\n')
    await generate({ mode: 'contract', client: {} })
    expect(read('src/lib/client.ts')).toBe('export const client = createORPCClient(\n')
  })
})

describe('readonly', () => {
  it('ends the contract with `as const` whatever readonly is, in its module and in a single file', async () => {
    await generate({ mode: 'contract' })
    expect(read('src/contract.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })

export type Post = z.infer<typeof PostSchema>

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePost = z.infer<typeof CreatePostSchema>

export const contract = {
  getPosts: oc
    .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
    .input(
      z.object({
        limit: z
          .preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1).max(100),
          )
          .exactOptional(),
      }),
    )
    .output(z.array(PostSchema)),
  postPosts: oc
    .meta(
      openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }),
    )
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
    .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(PostSchema),
  deletePostsPostId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/posts/{postId}',
        operationId: 'deletePost',
        successStatus: 204,
      }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    ),
} as const
`)
    await generate({ mode: 'contract', readonly: true, output: 'api.ts' })
    expect(read('api.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })

export type Post = z.infer<typeof PostSchema>

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePost = z.infer<typeof CreatePostSchema>

export const contract = {
  getPosts: oc
    .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
    .input(
      z.object({
        limit: z
          .preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1).max(100),
          )
          .exactOptional(),
      }),
    )
    .output(z.array(PostSchema)),
  postPosts: oc
    .meta(
      openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }),
    )
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
    .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(PostSchema),
  deletePostsPostId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/posts/{postId}',
        operationId: 'deletePost',
        successStatus: 204,
      }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    ),
} as const
`)
  })

  it('exports the router alone from the contract, and leaves the server procedures as they are', async () => {
    await generate({ mode: 'contract', components: {} })
    expect(read('src/contract.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from './components'

export const contract = {
  getPosts: oc
    .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
    .input(
      z.object({
        limit: z
          .preprocess(
            (val) =>
              typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
                ? globalThis.Number(val)
                : val,
            z.number().int().min(1).max(100),
          )
          .exactOptional(),
      }),
    )
    .output(z.array(PostSchema)),
  postPosts: oc
    .meta(
      openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }),
    )
    .input(CreatePostSchema)
    .output(PostSchema),
  getPostsPostId: oc
    .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    )
    .output(PostSchema),
  deletePostsPostId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/posts/{postId}',
        operationId: 'deletePost',
        successStatus: 204,
      }),
    )
    .input(
      z.object({
        postId: z.preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1),
        ),
      }),
    ),
} as const
`)
    await generate({ mode: 'server', readonly: true, output: 'server' })
    expect(read('server/src/handlers/posts.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
  .input(
    z.object({
      limit: z
        .preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1).max(100),
        )
        .exactOptional(),
    }),
  )
  .output(z.array(PostSchema))
  .handler(async ({ input }) => {})

export const postPosts = os
  .meta(openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }))
  .input(CreatePostSchema)
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const deletePostsPostId = os
  .meta(
    openapi({
      method: 'DELETE',
      path: '/posts/{postId}',
      operationId: 'deletePost',
      successStatus: 204,
    }),
  )
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .handler(async ({ input }) => {})
`)
  })
})

describe('a server written for oRPC 1', () => {
  it('keeps a handler and the middleware that stood before .route()', async () => {
    await generate({ mode: 'server' })
    const file = 'src/handlers/posts.ts'
    const generated = read(file)
    fs.writeFileSync(
      file,
      generated
        .replace("import { openapi } from '@orpc/openapi'\n", "import { auth } from '../auth'\n")
        .replace(
          "export const postPosts = os\n  .meta(openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }))",
          "export const postPosts = os\n  .use(auth)\n  .route({ method: 'POST', path: '/posts', successStatus: 201 })",
        )
        .replace(
          /(export const postPosts[\s\S]*?\.handler\(async \(\{ input \}\) => )\{\}/u,
          '$1{\n    return { id: 1, title: input.title }\n  }',
        ),
    )
    expect(read(file)).toBe(`import { os } from '@orpc/server'
import { auth } from '../auth'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from '../components'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
  .input(
    z.object({
      limit: z
        .preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1).max(100),
        )
        .exactOptional(),
    }),
  )
  .output(z.array(PostSchema))
  .handler(async ({ input }) => {})

export const postPosts = os
  .use(auth)
  .route({ method: 'POST', path: '/posts', successStatus: 201 })
  .input(CreatePostSchema)
  .output(PostSchema)
  .handler(async ({ input }) => {
    return { id: 1, title: input.title }
  })

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const deletePostsPostId = os
  .meta(
    openapi({
      method: 'DELETE',
      path: '/posts/{postId}',
      operationId: 'deletePost',
      successStatus: 204,
    }),
  )
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .handler(async ({ input }) => {})
`)
    await generate({ mode: 'server' })
    const merged = read(file)
    expect(merged).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from '../components'
import { auth } from '../auth'

export const getPosts = os
  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))
  .input(
    z.object({
      limit: z
        .preprocess(
          (val) =>
            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)
              ? globalThis.Number(val)
              : val,
          z.number().int().min(1).max(100),
        )
        .exactOptional(),
    }),
  )
  .output(z.array(PostSchema))
  .handler(async ({ input }) => {})

export const postPosts = os
  .use(auth)
  .meta(openapi({ method: 'POST', path: '/posts', operationId: 'createPost', successStatus: 201 }))
  .input(CreatePostSchema)
  .output(PostSchema)
  .handler(async ({ input }) => {
    return { id: 1, title: input.title }
  })

export const getPostsPostId = os
  .meta(openapi({ method: 'GET', path: '/posts/{postId}', operationId: 'getPost' }))
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .output(PostSchema)
  .handler(async ({ input }) => {})

export const deletePostsPostId = os
  .meta(
    openapi({
      method: 'DELETE',
      path: '/posts/{postId}',
      operationId: 'deletePost',
      successStatus: 204,
    }),
  )
  .input(
    z.object({
      postId: z.preprocess(
        (val) =>
          typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
        z.number().int().min(1),
      ),
    }),
  )
  .handler(async ({ input }) => {})
`)
    await generate({ mode: 'server' })
    expect(read(file)).toBe(merged)
  })
})

describe('single-file output', () => {
  it('writes the schemas and the contract into the .ts file', async () => {
    await generate({ mode: 'contract', output: 'src/api.ts' })
    expect(listFiles('src')).toStrictEqual(['api.ts'])
    expect(read('src/api.ts').split('\n').slice(0, 12)).toStrictEqual([
      "import { oc } from '@orpc/contract'",
      "import { openapi } from '@orpc/openapi'",
      "import * as z from 'zod'",
      '',
      'export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })',
      '',
      'export type Post = z.infer<typeof PostSchema>',
      '',
      'export const CreatePostSchema = z.object({ title: z.string() })',
      '',
      'export type CreatePost = z.infer<typeof CreatePostSchema>',
      '',
    ])
  })

  it('omits schema type aliases in a single file when exportSchemasTypes is false', async () => {
    await generate({ mode: 'contract', output: 'src/api.ts', exportSchemasTypes: false })
    const lines = read('src/api.ts').split('\n')
    expect(lines.filter((line) => line.startsWith('export type'))).toStrictEqual([])
    expect(lines.filter((line) => line.startsWith('export const'))).toStrictEqual([
      'export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })',
      'export const CreatePostSchema = z.object({ title: z.string() })',
      'export const contract = {',
    ])
  })

  it('writes the handler stubs of the contract with template, from the working directory', async () => {
    await generate({
      mode: 'contract',
      output: 'src/api/contract/index.ts',
      template: { output: 'src/api/handlers' },
    })
    expect(listFiles('src')).toStrictEqual([
      'api/contract/index.ts',
      'api/handlers/index.ts',
      'api/handlers/posts.ts',
      'api/index.ts',
    ])
    expect(read('src/api/index.ts').split('\n')[1]).toBe("import { contract } from './contract'")
    expect(read('src/api/handlers/posts.ts').split('\n').slice(0, 3)).toStrictEqual([
      "import { os } from '..'",
      '',
      'export const getPosts = os.getPosts.handler(async ({ input }) => {})',
    ])
    expect(read('src/api/handlers/index.ts')).toBe("export * from './posts'\n")
  })

  it('writes the handler stubs of a single file to src/handlers by default', async () => {
    await generate({ mode: 'contract', output: 'api.ts', template: {} })
    expect(read('src/index.ts').split('\n')[1]).toBe("import { contract } from '../api'")
    expect(read('src/handlers/posts.ts').split('\n')[0]).toBe("import { os } from '..'")
  })

  it('imports a single file into src/index.ts under pathAlias', async () => {
    await generate({ mode: 'contract', output: 'src/api.ts', template: {}, pathAlias: '@/' })
    expect(read('src/index.ts').split('\n')[1]).toBe("import { contract } from '@/api'")
  })

  it('shares no implementer when the single file is src/index.ts: each stub has its own', async () => {
    await generate({ mode: 'contract', output: 'src/index.ts', template: {} })
    expect(read('src/index.ts').split('\n').at(-2)).toBe('} as const')
    expect(read('src/handlers/posts.ts').split('\n').slice(0, 5)).toStrictEqual([
      "import { implement } from '@orpc/server'",
      "import { contract } from '..'",
      '',
      'const os = implement(contract)',
      '',
    ])
  })

  it('writes the schemas and server procedures into the .ts file', async () => {
    await generate({ output: 'src/api.ts' })
    const lines = read('src/api.ts').split('\n')
    expect(lines.slice(0, 3)).toStrictEqual([
      "import { os } from '@orpc/server'",
      "import { openapi } from '@orpc/openapi'",
      "import * as z from 'zod'",
    ])
    expect(lines.filter((line) => line.startsWith('export const'))).toStrictEqual([
      'export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })',
      'export const CreatePostSchema = z.object({ title: z.string() })',
      'export const getPosts = os',
      'export const postPosts = os',
      'export const getPostsPostId = os',
      'export const deletePostsPostId = os',
    ])
  })

  describe('a server module that is there', () => {
    const PETS = `openapi: 3.1.0
info: { title: Pets, version: '1' }
paths:
  /pets:
    get:
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
components:
  schemas:
    Pet: { type: object, required: [name], properties: { name: { type: string } } }
    Tag: { type: string }
`
    const GENERATED = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const PetSchema = z.object({ name: z.string() })

export type Pet = z.infer<typeof PetSchema>

export const TagSchema = z.string()

export type Tag = z.infer<typeof TagSchema>

export const getPets = os
  .meta(openapi({ method: 'GET', path: '/pets' }))
  .output(PetSchema)
  .handler(async () => {})
`
    /** `GENERATED` with a handler, a helper it reads and an import of the user's. */
    const IMPLEMENTED = GENERATED.replace(
      "import * as z from 'zod'\n",
      "import * as z from 'zod'\nimport { db } from './db'\n",
    )
      .replace(
        'export const getPets = os',
        '// The pets a page holds.\nconst LIMIT = 10\n\nexport const getPets = os',
      )
      .replace(
        '.handler(async () => {})',
        ".handler(async () => {\n    console.log('listed pets')\n    return db.first(LIMIT)\n  })",
      )
    const single = { input: 'pets.yaml', output: 'src/api.ts' }

    it('keeps an implemented handler, a helper and an import across a run of the same document', async () => {
      fs.writeFileSync('pets.yaml', PETS)
      await generate(single)
      expect(read('src/api.ts')).toBe(GENERATED)
      fs.writeFileSync('src/api.ts', IMPLEMENTED)
      await generate(single)
      expect(read('src/api.ts')).toBe(IMPLEMENTED)
    })

    it('writes the schemas again as the document has them, and a new route as a stub, beside the handler', async () => {
      fs.writeFileSync('pets.yaml', PETS)
      await generate(single)
      fs.writeFileSync('src/api.ts', IMPLEMENTED)
      // `Pet` takes an `age`, `Owner` arrives, `Tag` leaves, and `/pets` takes a POST.
      fs.writeFileSync(
        'pets.yaml',
        PETS.replace(
          'Pet: { type: object, required: [name], properties: { name: { type: string } } }\n    Tag: { type: string }',
          'Pet: { type: object, required: [name, age], properties: { name: { type: string }, age: { type: integer } } }\n    Owner: { type: string }',
        ).replace(
          'components:',
          "    post:\n      responses:\n        '204': { description: Done }\ncomponents:",
        ),
      )
      await generate(single)
      const merged = IMPLEMENTED.replace(
        'z.object({ name: z.string() })',
        'z.object({ name: z.string(), age: z.int() })',
      )
        // A schema the document dropped stays, as a helper would, after the generator's.
        .replace(
          'export const TagSchema = z.string()',
          'export const OwnerSchema = z.string()\n\nexport type Owner = z.infer<typeof OwnerSchema>\n\nexport const TagSchema = z.string()',
        )
      expect(read('src/api.ts')).toBe(`${merged}
export const postPets = os
  .meta(openapi({ method: 'POST', path: '/pets', successStatus: 204, successDescription: 'Done' }))
  .handler(async () => {})
`)
      await generate(single)
      expect(read('src/api.ts').split("console.log('listed pets')")).toHaveLength(2)
    })

    it('fails with HandlerMergeError before it writes the file when a new schema takes a name the user imports', async () => {
      fs.writeFileSync('pets.yaml', PETS)
      await generate(single)
      const edited = IMPLEMENTED.replace('import { db }', 'import { db, OwnerSchema }')
      fs.writeFileSync('src/api.ts', edited)
      fs.writeFileSync(
        'pets.yaml',
        PETS.replace('    Tag: { type: string }', '    Owner: { type: string }'),
      )
      const parsed = await Effect.runPromise(parseConfig({ mode: 'server', ...single }))
      const error = await Effect.runPromise(
        Effect.flip(Effect.provide(orpc(parsed), NodeFileSystem.layer)),
      )
      expect(error).toStrictEqual(
        new HandlerMergeError({
          message: `cannot write a procedure or a schema under a name ${path.resolve('src/api.ts')} already declares for code of its own (a helper, an import); rename that code and what reads it, then run again:\n  OwnerSchema`,
        }),
      )
      expect(read('src/api.ts')).toBe(edited)
    })

    it('drops the types an earlier version wrote beside a recursive schema, and keeps the handler', async () => {
      fs.writeFileSync(
        'nodes.yaml',
        `openapi: 3.1.0
info: { title: Nodes, version: '1' }
paths:
  /nodes:
    get:
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Node' }
components:
  schemas:
    Node: { type: object, properties: { children: { type: array, items: { $ref: '#/components/schemas/Node' } } } }
`,
      )
      const handler = '.handler(async () => {\n    return { children: [] }\n  })'
      // As wakusei wrote it with oas-truth 0.24, before the types were named after their keys.
      fs.mkdirSync('src', { recursive: true })
      fs.writeFileSync(
        'src/api.ts',
        `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

type NodeType = { children?: NodeType[] }

export const NodeSchema: z.ZodType<NodeType> = z.object({
  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),
})

export type NodeSchema = z.infer<typeof NodeSchema>

export const getNodes = os
  .meta(openapi({ method: 'GET', path: '/nodes' }))
  .output(NodeSchema)
  ${handler}
`,
      )
      await generate({ input: 'nodes.yaml', output: 'src/api.ts' })
      expect(read('src/api.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export type Node = { children?: Node[] }

export const NodeSchema: z.ZodType<Node> = z.object({
  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),
})

export const getNodes = os
  .meta(openapi({ method: 'GET', path: '/nodes' }))
  .output(NodeSchema)
  ${handler}
`)
    })

    it('drops the type an earlier version wrote beside a recursive schema whose type now takes its name (#217)', async () => {
      fs.writeFileSync(
        'errors.yaml',
        `openapi: 3.1.0
info: { title: Errors, version: '1' }
paths:
  /errors:
    get:
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
components:
  schemas:
    Error: { type: object, properties: { cause: { $ref: '#/components/schemas/Error' } } }
`,
      )
      const head = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'
`
      const procedure = `export const getErrors = os
  .meta(openapi({ method: 'GET', path: '/errors' }))
  .output(ErrorSchema)
  .handler(async () => {
    return {}
  })
`
      // As wakusei wrote it with oas-truth 0.24, whose private type took the name `ErrorType`.
      fs.mkdirSync('src', { recursive: true })
      fs.writeFileSync(
        'src/api.ts',
        `${head}
type ErrorType = { cause?: ErrorType }

export const ErrorSchema: z.ZodType<ErrorType> = z.object({
  cause: z.lazy(() => ErrorSchema).exactOptional(),
})

export type ErrorSchema = z.infer<typeof ErrorSchema>

${procedure}`,
      )
      await generate({ input: 'errors.yaml', output: 'src/api.ts' })
      expect(read('src/api.ts')).toBe(`${head}
export type ErrorType = { cause?: ErrorType }

export const ErrorSchema: z.ZodType<ErrorType> = z.object({
  cause: z.lazy(() => ErrorSchema).exactOptional(),
})

${procedure}`)
    })

    it('keeps the type an earlier version named after a key that hides a global type, as the user may read it (#217)', async () => {
      fs.writeFileSync(
        'errors.yaml',
        `openapi: 3.1.0
info: { title: Errors, version: '1' }
paths:
  /errors:
    get:
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
components:
  schemas:
    Error: { type: object, properties: { message: { type: string } } }
`,
      )
      const handler = ".handler(async () => {\n    return { message: 'oops' }\n  })"
      const procedure = `export const getErrors = os
  .meta(openapi({ method: 'GET', path: '/errors' }))
  .output(ErrorSchema)
  ${handler}
`
      const schema = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const ErrorSchema = z.object({ message: z.string().exactOptional() })
`
      // As wakusei wrote it with oas-truth 0.28, before a type took `Type` after a global's name.
      fs.mkdirSync('src', { recursive: true })
      fs.writeFileSync(
        'src/api.ts',
        `${schema}\nexport type Error = z.infer<typeof ErrorSchema>\n\n${procedure}`,
      )
      await generate({ input: 'errors.yaml', output: 'src/api.ts' })
      expect(read('src/api.ts')).toBe(
        `${schema}\nexport type ErrorType = z.infer<typeof ErrorSchema>\n\nexport type Error = z.infer<typeof ErrorSchema>\n\n${procedure}`,
      )
    })

    it('writes a contract again as the document has it', async () => {
      fs.writeFileSync('pets.yaml', PETS)
      await generate({ ...single, mode: 'contract' })
      const contract = read('src/api.ts')
      fs.writeFileSync('src/api.ts', `${contract}\nexport const stale = 1\n`)
      await generate({ ...single, mode: 'contract' })
      expect(read('src/api.ts')).toBe(contract)
    })
  })
})

describe('components', () => {
  it.each([
    ['the responses written beside the schemas', { exportResponses: true }, 'ErrorResponseType'],
    ['the schemas alone', { exportSchemas: true }, 'ErrorResponse'],
    [
      'the parameters, not the responses',
      { exportSchemas: true, exportParameters: true },
      'ErrorResponse',
    ],
  ])(
    "keeps a schema's type apart from the constants of the kinds it writes, with %s (#219)",
    async (_, flags, type) => {
      fs.writeFileSync(
        'errors.yaml',
        `openapi: 3.1.0
info: { title: Errors, version: '1' }
paths:
  /pets:
    get:
      responses:
        '200': { description: ok }
        '404': { $ref: '#/components/responses/Error' }
components:
  schemas:
    ErrorResponse: { type: object, properties: { message: { type: string } } }
  responses:
    Error:
      description: error
      content:
        application/json:
          schema: { $ref: '#/components/schemas/ErrorResponse' }
`,
      )
      await generate({ input: 'errors.yaml', output: '.', mode: 'contract', ...flags })
      const types = listFiles('src')
        .flatMap((file) => read(`src/${file}`).split('\n'))
        .filter((line) => line.startsWith('export type '))
      expect(types).toStrictEqual([`export type ${type} = z.infer<typeof ErrorResponseSchema>`])
    },
  )

  it('writes split schema files and their barrel', async () => {
    await generate({ components: { schemas: { output: 'src/schemas', split: true } } })
    expect(listFiles('src')).toStrictEqual([
      'handlers/index.ts',
      'handlers/posts.ts',
      'schemas/createPost.ts',
      'schemas/index.ts',
      'schemas/post.ts',
    ])
    expect(read('src/schemas/index.ts')).toBe(
      "export * from './createPost'\nexport * from './post'\n",
    )
    expect(read('src/handlers/posts.ts').split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '../schemas'",
    )
  })

  it('removes the module of a schema the document no longer has, and keeps the files it did not write', async () => {
    const config = { components: { schemas: { output: 'src/schemas', split: true } } }
    await generate(config)
    fs.writeFileSync('src/schemas/custom-refinements.ts', 'export const refine = 1\n')
    fs.mkdirSync('src/schemas/extra')
    fs.writeFileSync('src/schemas/extra/keep.ts', 'export const keep = 1\n')
    fs.writeFileSync('openapi.yaml', SPEC.replaceAll('CreatePost', 'NewPost'))

    await generate(config)

    expect(listFiles('src/schemas')).toStrictEqual([
      'custom-refinements.ts',
      'extra/keep.ts',
      'index.ts',
      'newPost.ts',
      'post.ts',
    ])
    expect(read('src/schemas/index.ts')).toBe("export * from './newPost'\nexport * from './post'\n")
  })

  it('removes a split directory whose entries are all gone, when nothing else is in it', async () => {
    const config = {
      input: 'responses.yaml',
      components: { responses: { output: 'src/responses', split: true } },
    }
    await generate(config)
    expect(listFiles('src/responses')).toStrictEqual(['index.ts', 'notFound.ts'])
    fs.writeFileSync(
      'responses.yaml',
      SPEC_WITH_RESPONSES.replace(
        '$ref: "#/components/responses/NotFound"',
        'description: Not Found',
      ).replace(/ {2}responses:\n {4}NotFound:\n(?: {6,}.*\n)+/u, ''),
    )

    await generate(config)

    expect(fs.existsSync('src/responses')).toBe(false)
  })

  it('omits schema type aliases when exportSchemasTypes is false', async () => {
    await generate({ exportSchemasTypes: false })
    expect(read('src/components/index.ts')).toBe(`import * as z from 'zod'

export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })

export const CreatePostSchema = z.object({ title: z.string() })
`)
  })

  it('writes only the schemas when no export flag is set', async () => {
    await generate({ input: 'responses.yaml' })
    expect(listFiles('src/components')).toStrictEqual(['index.ts'])
    expect(read('src/components/index.ts')).toBe(`import * as z from 'zod'

export const PostSchema = z.object({ id: z.int().exactOptional() })

export type Post = z.infer<typeof PostSchema>

export const ErrorResponseSchema = z.object({ message: z.string().exactOptional() })

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>
`)
  })

  it('writes each flagged kind to its own file, importing the schemas, behind a barrel', async () => {
    await generate({ input: 'responses.yaml', exportResponses: true, exportParameters: true })
    expect(listFiles('src/components')).toStrictEqual([
      'index.ts',
      'parameters.ts',
      'responses.ts',
      'schemas.ts',
    ])
    expect(read('src/components/responses.ts'))
      .toBe(`import { ErrorResponseSchema } from './schemas'

export const NotFoundResponse = {
  description: 'Not Found',
  content: { 'application/json': { schema: ErrorResponseSchema } },
}
`)
    expect(read('src/components/parameters.ts')).toBe(`import * as z from 'zod'

export const LimitParamsSchema = z.preprocess(
  (val) =>
    typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
  z.number().int(),
)
`)
    expect(read('src/components/index.ts')).toBe(
      "export * from './parameters'\nexport * from './responses'\nexport * from './schemas'\n",
    )
    expect(read('src/handlers/posts.ts').split('\n')[2]).toBe(
      "import { ErrorResponseSchema, PostSchema } from '../components/schemas'",
    )
  })

  it('writes components.mediaTypes behind exportMediaTypes, with their types', async () => {
    fs.writeFileSync(
      'media.yaml',
      `openapi: 3.1.0
info: { title: t, version: '1' }
paths: {}
components:
  schemas:
    Pet: { type: object, required: [name], properties: { name: { type: string } } }
  mediaTypes:
    PetJson:
      schema: { $ref: '#/components/schemas/Pet' }
`,
    )
    await generate({ input: 'media.yaml', exportMediaTypes: true, exportMediaTypesTypes: true })
    expect(listFiles('src/components')).toStrictEqual(['index.ts', 'media-types.ts', 'schemas.ts'])
    expect(read('src/components/media-types.ts')).toBe(`import * as z from 'zod'
import { PetSchema } from './schemas'

export const PetJsonMediaTypeSchema = PetSchema

export type PetJsonMediaType = z.infer<typeof PetJsonMediaTypeSchema>
`)
  })

  it('writes a kind configured under components without its flag', async () => {
    await generate({
      input: 'responses.yaml',
      components: { responses: { output: 'src/responses.ts' } },
    })
    expect(listFiles('src')).toStrictEqual([
      'components/schemas.ts',
      'handlers/index.ts',
      'handlers/posts.ts',
      'responses.ts',
    ])
    expect(read('src/responses.ts').split('\n')[0]).toBe(
      "import { ErrorResponseSchema } from './components/schemas'",
    )
  })

  it('aggregates the schemas and every flagged kind into components.output', async () => {
    await generate({
      input: 'responses.yaml',
      exportResponses: true,
      readonly: true,
      components: { output: 'src/components/api.ts' },
    })
    expect(listFiles('src/components')).toStrictEqual(['api.ts'])
    expect(read('src/components/api.ts').split('\n').slice(-5)).toStrictEqual([
      'export const NotFoundResponse = {',
      "  description: 'Not Found',",
      "  content: { 'application/json': { schema: ErrorResponseSchema } },",
      '} as const',
      '',
    ])
    expect(read('src/handlers/posts.ts').split('\n')[2]).toBe(
      "import { ErrorResponseSchema, PostSchema } from '../components/api'",
    )
  })

  it('routes schema imports through pathAlias', async () => {
    await generate({ pathAlias: '@/' })
    expect(read('src/handlers/posts.ts').split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '@/components'",
    )
  })

  it('rewrites the relative import of the schemas a handler file holds once pathAlias is set', async () => {
    await generate({})
    const before = read('src/handlers/posts.ts')
    expect(before.split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '../components'",
    )
    await generate({ pathAlias: '@/' })
    expect(read('src/handlers/posts.ts')).toBe(
      before.replace("from '../components'", "from '@/components'"),
    )
  })

  it('imports schemas outside <output>/src relatively, even with pathAlias', async () => {
    await generate({ pathAlias: '@/', components: { schemas: { output: 'schemas.ts' } } })
    expect(read('src/handlers/posts.ts').split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '../../schemas'",
    )
  })

  it('imports schemas written into another package by components.schemas.package', async () => {
    fs.mkdirSync('packages/schemas', { recursive: true })
    fs.writeFileSync('packages/schemas/package.json', '{"name":"@packages/schemas"}')
    await generate({
      input: 'responses.yaml',
      components: {
        schemas: { output: 'packages/schemas/src', split: true, package: '@packages/schemas' },
        responses: { output: 'src/responses.ts' },
      },
    })
    expect([
      read('src/handlers/posts.ts').split('\n')[2],
      read('src/responses.ts').split('\n')[0],
      read('packages/schemas/src/post.ts').split('\n')[0],
    ]).toStrictEqual([
      "import { ErrorResponseSchema, PostSchema } from '@packages/schemas'",
      "import { ErrorResponseSchema } from '@packages/schemas'",
      "import * as z from 'zod'",
    ])
  })

  it('imports a components file in another package by components.package', async () => {
    fs.mkdirSync('packages/api', { recursive: true })
    fs.writeFileSync('packages/api/package.json', '{"name":"@packages/api"}')
    await generate({
      components: { output: 'packages/api/index.ts', package: '@packages/api' },
    })
    expect(read('src/handlers/posts.ts').split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '@packages/api'",
    )
  })

  it('writes one file per entry when a kind is split', async () => {
    await generate({
      input: 'responses.yaml',
      components: {
        responses: { output: 'src/responses', split: true },
        parameters: { output: 'src/parameters', split: true, exportTypes: true },
      },
    })
    expect(listFiles('src')).toStrictEqual([
      'components/schemas.ts',
      'handlers/index.ts',
      'handlers/posts.ts',
      'parameters/index.ts',
      'parameters/limit.ts',
      'responses/index.ts',
      'responses/notFound.ts',
    ])
    expect(read('src/responses/index.ts')).toBe("export * from './notFound'\n")
    expect(read('src/responses/notFound.ts'))
      .toBe(`import { ErrorResponseSchema } from '../components/schemas'

export const NotFoundResponse = {
  description: 'Not Found',
  content: { 'application/json': { schema: ErrorResponseSchema } },
}
`)
    expect(read('src/parameters/limit.ts')).toBe(`import * as z from 'zod'

export const LimitParamsSchema = z.preprocess(
  (val) =>
    typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
  z.number().int(),
)

export type LimitParams = z.infer<typeof LimitParamsSchema>
`)
  })

  it('splits each kind independently of schemas.split', async () => {
    await generate({
      input: 'responses.yaml',
      components: {
        schemas: { output: 'src/schemas', split: true },
        responses: { output: 'src/responses', split: true },
        parameters: { output: 'src/parameters.ts' },
      },
    })
    expect(listFiles('src')).toStrictEqual([
      'handlers/index.ts',
      'handlers/posts.ts',
      'parameters.ts',
      'responses/index.ts',
      'responses/notFound.ts',
      'schemas/errorResponse.ts',
      'schemas/index.ts',
      'schemas/post.ts',
    ])
    expect(read('src/responses/notFound.ts')).toBe(`import { ErrorResponseSchema } from '../schemas'

export const NotFoundResponse = {
  description: 'Not Found',
  content: { 'application/json': { schema: ErrorResponseSchema } },
}
`)
    expect(read('src/parameters.ts')).toBe(`import * as z from 'zod'

export const LimitParamsSchema = z.preprocess(
  (val) =>
    typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val) ? globalThis.Number(val) : val,
  z.number().int(),
)
`)
  })

  it('honors components.schemas.exportTypes when the top-level flag is off', async () => {
    await generate({
      exportSchemasTypes: false,
      components: { schemas: { output: 'src/schemas.ts', exportTypes: true } },
    })
    expect(read('src/schemas.ts')).toBe(`import * as z from 'zod'

export const PostSchema = z.object({ id: z.int().min(1), title: z.string() })

export type Post = z.infer<typeof PostSchema>

export const CreatePostSchema = z.object({ title: z.string() })

export type CreatePost = z.infer<typeof CreatePostSchema>
`)
  })
})

const NO_CONTENT = "{ responses: { '204': { description: No Content } } }"

/** A document with a `GET` operation, answered with no content, on each of `paths`. */
function spec(paths: readonly string[]) {
  return `openapi: 3.1.0\ninfo: { title: Profiles, version: '1' }\npaths:\n${paths
    .map((entry) => `  ${entry}:\n    get: ${NO_CONTENT}\n`)
    .join('')}`
}

/** `POST /orders` and a webhook `orders` of `method`, each answered with no content. */
function ordersSpec(method: string) {
  return `openapi: 3.1.0\ninfo: { title: Orders, version: '1' }\npaths:\n  /orders:\n    post: { operationId: createOrder, responses: { '204': { description: created } } }\nwebhooks:\n  orders:\n    ${method}: { operationId: orderReceived, responses: { '204': { description: received } } }\n`
}

/**
 * Writes the handler file `file` with its first stub logging `PATH` and its second `HOOK`, each
 * body indented as a handler of its chain is (`indent`), and answers what it wrote.
 */
function implementTwo(file: string, indent: string) {
  const body = (marker: string) =>
    `.handler(async () => {\n${indent}  console.log('${marker}')\n${indent}})`
  const implemented = read(file)
    .replace('.handler(async () => {})', body('PATH'))
    .replace('.handler(async () => {})', body('HOOK'))
  fs.writeFileSync(file, implemented)
  return implemented
}

describe('merge', () => {
  it('writes the stubs of an earlier version, which throw NOT_IMPLEMENTED, again as empty ones', async () => {
    await generate({})
    const generated = read('src/handlers/posts.ts')
    fs.writeFileSync(
      'src/handlers/posts.ts',
      generated
        .replace(
          "import { os } from '@orpc/server'",
          "import { os, ORPCError } from '@orpc/server'",
        )
        .replaceAll(
          'async ({ input }) => {}',
          "async ({ input }) => {\n    throw new ORPCError('NOT_IMPLEMENTED')\n  }",
        ),
    )
    await generate({})
    expect(read('src/handlers/posts.ts')).toBe(generated)
  })

  it('writes the template stubs of an earlier version, which throw NOT_IMPLEMENTED, again as empty ones', async () => {
    await generate({ mode: 'contract', template: {} })
    const generated = read('src/handlers/posts.ts')
    fs.writeFileSync(
      'src/handlers/posts.ts',
      `import { ORPCError } from '@orpc/server'\n${generated.replaceAll(
        'async ({ input }) => {}',
        "async ({ input }) => {\n  throw new ORPCError('NOT_IMPLEMENTED')\n}",
      )}`,
    )
    await generate({ mode: 'contract', template: {} })
    expect(read('src/handlers/posts.ts')).toBe(`import { os } from '..'

export const getPosts = os.getPosts.handler(async ({ input }) => {})

export const postPosts = os.postPosts.handler(async ({ input }) => {})

export const getPostsPostId = os.getPostsPostId.handler(async ({ input }) => {})

export const deletePostsPostId = os.deletePostsPostId.handler(async ({ input }) => {})
`)
  })

  it('keeps a handler implementation across regeneration', async () => {
    await generate({})
    fs.writeFileSync(
      'src/handlers/posts.ts',
      read('src/handlers/posts.ts').replace(
        '.handler(async ({ input }) => {})',
        '.handler(async ({ input }) => { return db.posts.findMany() })',
      ),
    )
    await generate({})
    expect(read('src/handlers/posts.ts')).toBe(
      ZOD_HANDLERS.replace(
        '.handler(async ({ input }) => {})',
        '.handler(async ({ input }) => {\n    return db.posts.findMany()\n  })',
      ),
    )
  })

  it('keeps an expression handler and a named handler across regeneration', async () => {
    fs.writeFileSync(
      'pets.yaml',
      `openapi: 3.1.0\ninfo: { title: Pets, version: '1' }\npaths:\n  /pets:\n    get: ${NO_CONTENT}\n    delete: ${NO_CONTENT}\n`,
    )
    await generate({ input: 'pets.yaml' })
    const implemented = read('src/handlers/pets.ts')
      .replace('.handler(async () => {})', '.handler(async () => readA())')
      .replace('.handler(async () => {})', '.handler(myHandler)')
    expect(implemented).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getPets = os
  .meta(openapi({ method: 'GET', path: '/pets', successStatus: 204 }))
  .handler(async () => readA())

export const deletePets = os
  .meta(openapi({ method: 'DELETE', path: '/pets', successStatus: 204 }))
  .handler(myHandler)
`)
    fs.writeFileSync('src/handlers/pets.ts', implemented)
    await generate({ input: 'pets.yaml' })
    expect(read('src/handlers/pets.ts')).toBe(implemented)
  })

  it('stops before it writes a file when a new route takes the name of a helper of its file', async () => {
    const document = `openapi: 3.1.0\ninfo: { title: Pets, version: '1' }\npaths:\n  /pets:\n    get: ${NO_CONTENT}\n`
    fs.writeFileSync('pets.yaml', document)
    await generate({ input: 'pets.yaml' })
    const implemented = read('src/handlers/pets.ts')
      .replace(
        'export const getPets',
        "export const getPetsCount = () => ['Milo', 'Luna'].length\n\nexport const getPets",
      )
      .replace(
        '.handler(async () => {})',
        '.handler(async () => {\n    return getPetsCount()\n  })',
      )
    fs.writeFileSync('src/handlers/pets.ts', implemented)
    const barrel = read('src/handlers/index.ts')
    fs.writeFileSync('pets.yaml', `${document}  /pets/count:\n    get: ${NO_CONTENT}\n`)
    const parsed = await Effect.runPromise(
      parseConfig({ input: 'pets.yaml', mode: 'server', output: '.' }),
    )
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(orpc(parsed), NodeFileSystem.layer)),
    )
    expect(error).toStrictEqual(
      new HandlerMergeError({
        message:
          'cannot write a procedure under a name its handler file already declares for code of its own (a helper, an import); rename that code and what reads it, then run again:\n  pets.ts: getPetsCount',
      }),
    )
    expect(listFiles('src/handlers')).toStrictEqual(['index.ts', 'pets.ts'])
    expect(read('src/handlers/pets.ts')).toBe(implemented)
    expect(read('src/handlers/index.ts')).toBe(barrel)
  })

  describe('a webhook served at the path of an operation of paths', () => {
    const ORDERS = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const postOrders = os
  .meta(
    openapi({
      method: 'POST',
      path: '/orders',
      operationId: 'createOrder',
      successStatus: 204,
      successDescription: 'created',
    }),
  )
  .handler(async () => {
    console.log('PATH')
  })

export const getOrders = os
  .meta(
    openapi({
      method: 'GET',
      path: '/orders',
      operationId: 'orderReceived',
      successStatus: 204,
      successDescription: 'received',
    }),
  )
  .handler(async () => {
    console.log('HOOK')
  })
`

    it('keeps both handlers across regeneration when the methods differ', async () => {
      fs.writeFileSync('orders.yaml', ordersSpec('get'))
      await generate({ input: 'orders.yaml' })
      expect(implementTwo('src/handlers/orders.ts', '  ')).toBe(ORDERS)
      await generate({ input: 'orders.yaml' })
      expect(read('src/handlers/orders.ts')).toBe(ORDERS)
    })

    it('stops server mode before it writes a file once the methods are one, naming both', async () => {
      fs.writeFileSync('orders.yaml', ordersSpec('get'))
      await generate({ input: 'orders.yaml' })
      implementTwo('src/handlers/orders.ts', '  ')
      const barrel = read('src/handlers/index.ts')
      fs.writeFileSync('orders.yaml', ordersSpec('post'))
      const parsed = await Effect.runPromise(
        parseConfig({ input: 'orders.yaml', mode: 'server', output: '.' }),
      )
      const error = await Effect.runPromise(
        Effect.flip(Effect.provide(orpc(parsed), NodeFileSystem.layer)),
      )
      expect(error).toStrictEqual(
        new RouteConflictError({
          message:
            'cannot serve two operations at one method and path: oRPC routes each request to one procedure, and the handlers of the two could not be told apart; give the webhook another name in the document, or generate from one without it, then run again:\n  POST /orders: paths./orders.post and webhooks.orders.post',
        }),
      )
      expect(listFiles('src')).toStrictEqual(['handlers/index.ts', 'handlers/orders.ts'])
      expect(read('src/handlers/orders.ts')).toBe(ORDERS)
      expect(read('src/handlers/index.ts')).toBe(barrel)
    })

    it('keeps both handlers of a contract, which are found by name', async () => {
      fs.writeFileSync('orders.yaml', ordersSpec('post'))
      await generate({ input: 'orders.yaml', mode: 'contract', template: {} })
      implementTwo('src/handlers/orders.ts', '')
      await generate({ input: 'orders.yaml', mode: 'contract', template: {} })
      expect(read('src/handlers/orders.ts')).toBe(`import { os } from '..'

export const postOrders = os.postOrders.handler(async () => {
  console.log('PATH')
})

export const postOrders2 = os.postOrders2.handler(async () => {
  console.log('HOOK')
})
`)
    })
  })

  it('keeps the handler of the remaining path when the path that held its name is deleted', async () => {
    fs.writeFileSync('profiles.yaml', spec(['/users/my-profile', '/users/my_profile']))
    await generate({ input: 'profiles.yaml' })
    fs.writeFileSync(
      'src/handlers/users.ts',
      read('src/handlers/users.ts')
        .replace('.handler(async () => {})', '.handler(async () => {\n    return readA()\n  })')
        .replace('.handler(async () => {})', '.handler(async () => {\n    return readB()\n  })'),
    )
    // Both paths in another order: each keeps its name, and its handler.
    fs.writeFileSync('profiles.yaml', spec(['/users/my_profile', '/users/my-profile']))
    await generate({ input: 'profiles.yaml' })
    expect(read('src/handlers/users.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getUsersMyProfile2 = os
  .meta(openapi({ method: 'GET', path: '/users/my_profile', successStatus: 204 }))
  .handler(async () => {
    return readB()
  })

export const getUsersMyProfile = os
  .meta(openapi({ method: 'GET', path: '/users/my-profile', successStatus: 204 }))
  .handler(async () => {
    return readA()
  })
`)
    // `/users/my_profile` alone takes the name `/users/my-profile` had, not its handler.
    fs.writeFileSync('profiles.yaml', spec(['/users/my_profile']))
    await generate({ input: 'profiles.yaml' })
    expect(read('src/handlers/users.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getUsersMyProfile = os
  .meta(openapi({ method: 'GET', path: '/users/my_profile', successStatus: 204 }))
  .handler(async () => {
    return readB()
  })
`)
  })

  it('keeps .use(), .callable() and user imports, and settles after one pass', async () => {
    await generate({})
    fs.writeFileSync(
      'src/handlers/posts.ts',
      `import { authMiddleware } from '../middleware'\n${read('src/handlers/posts.ts')
        .replace(
          "export const getPosts = os\n  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))",
          "export const getPosts = os\n  .use(authMiddleware)\n  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))",
        )
        .replace(
          '  .handler(async ({ input }) => {})\n\nexport const postPosts',
          '  .handler(async ({ input }) => {\n    return []\n  })\n  .callable()\n\nexport const postPosts',
        )}`,
    )
    await generate({})
    const second = read('src/handlers/posts.ts')
    expect(second.split('\n').slice(0, 28)).toStrictEqual([
      "import { os } from '@orpc/server'",
      "import { openapi } from '@orpc/openapi'",
      "import * as z from 'zod'",
      "import { CreatePostSchema, PostSchema } from '../components'",
      "import { authMiddleware } from '../middleware'",
      '',
      'export const getPosts = os',
      '  .use(authMiddleware)',
      "  .meta(openapi({ method: 'GET', path: '/posts', operationId: 'listPosts' }))",
      '  .input(',
      '    z.object({',
      '      limit: z',
      '        .preprocess(',
      '          (val) =>',
      "            typeof val === 'string' && /^-?(?:0|[1-9]\\d*)$/.test(val)",
      '              ? globalThis.Number(val)',
      '              : val,',
      '          z.number().int().min(1).max(100),',
      '        )',
      '        .exactOptional(),',
      '    }),',
      '  )',
      '  .output(z.array(PostSchema))',
      '  .handler(async ({ input }) => {',
      '    return []',
      '  })',
      '  .callable()',
      '',
    ])
    await generate({})
    expect(read('src/handlers/posts.ts')).toBe(second)
  })
})

describe('importExtension', () => {
  it('writes the imports of server mode with it, the barrels included', async () => {
    await generate({
      importExtension: '.js',
      components: { schemas: { output: 'src/schemas', split: true } },
    })
    expect(read('src/handlers/index.ts')).toBe("export * from './posts.js'\n")
    expect(read('src/handlers/posts.ts').split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '../schemas/index.js'",
    )
    expect(read('src/schemas/index.ts')).toBe(
      "export * from './createPost.js'\nexport * from './post.js'\n",
    )
  })

  it('writes the imports between split schema files with it', async () => {
    fs.writeFileSync(
      'pets.yaml',
      `openapi: 3.1.0
info: { title: Pets, version: '1' }
paths: {}
components:
  schemas:
    Tag: { type: string }
    Pet: { type: object, properties: { tag: { $ref: '#/components/schemas/Tag' } } }
`,
    )
    await generate({
      input: 'pets.yaml',
      importExtension: '.ts',
      components: { schemas: { output: 'src/schemas', split: true } },
    })
    expect(read('src/schemas/pet.ts').split('\n').slice(0, 3)).toStrictEqual([
      "import * as z from 'zod'",
      "import { TagSchema } from './tag.ts'",
      '',
    ])
  })

  it('writes the imports of the implementer, its stubs and the client with it, under pathAlias', async () => {
    await generate({
      mode: 'contract',
      importExtension: '.js',
      pathAlias: '@/',
      template: {},
      client: { baseUrl: '/' },
    })
    expect(read('src/index.ts').split('\n')[1]).toBe("import { contract } from '@/contract.js'")
    expect(read('src/handlers/posts.ts').split('\n')[0]).toBe("import { os } from '../index.js'")
    expect(read('src/handlers/index.ts')).toBe("export * from './posts.js'\n")
    expect(read('src/lib/client.ts').split('\n')[4]).toBe(
      "import { contract } from '@/contract.js'",
    )
  })

  it('rewrites the imports of an existing handler file when it is set or unset, keeping the handlers', async () => {
    await generate({})
    const file = 'src/handlers/posts.ts'
    fs.writeFileSync(
      file,
      read(file).replace('async ({ input }) => {}', 'async ({ input }) => {\n    return []\n  }'),
    )

    await generate({ importExtension: '.js' })
    expect(read(file).split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '../components/index.js'",
    )
    expect(
      read(file)
        .split('\n')
        .filter((line) => line.includes('return')),
    ).toStrictEqual(['    return []'])

    await generate({})
    expect(read(file).split('\n')[3]).toBe(
      "import { CreatePostSchema, PostSchema } from '../components'",
    )
    expect(
      read(file)
        .split('\n')
        .filter((line) => line.includes('return')),
    ).toStrictEqual(['    return []'])
  })
})

describe('methods', () => {
  const FILES = `openapi: 3.1.0
info: { title: Files, version: '1' }
paths:
  /files/{id}:
    parameters:
      - { name: id, in: path, required: true, schema: { type: string } }
    get:
      responses:
        '200': { description: The file }
    head:
      responses:
        '200': { description: The headers of the file }
    options:
      responses:
        '204': { description: Allowed methods }
  /echo:
    $ref: '#/components/pathItems/Echo'
components:
  pathItems:
    Echo:
      trace:
        responses:
          '200': { description: The request }
`

  it('writes a HEAD operation, and warns of each OPTIONS and TRACE one it skips', async () => {
    fs.writeFileSync('files.yaml', FILES)

    const result = await generate({ input: 'files.yaml', mode: 'contract', output: 'api.ts' })

    expect(result).toStrictEqual({
      warnings: [
        'skipped OPTIONS /files/{id}, which an oRPC route cannot declare',
        'skipped TRACE /echo, which an oRPC route cannot declare',
      ],
    })
    expect(read('api.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const contract = {
  getFilesId: oc
    .meta(openapi({ method: 'GET', path: '/files/{id}', successDescription: 'The file' }))
    .input(z.object({ id: z.string() })),
  headFilesId: oc
    .meta(
      openapi({
        method: 'HEAD',
        path: '/files/{id}',
        successDescription: 'The headers of the file',
      }),
    )
    .input(z.object({ id: z.string() })),
} as const
`)
  })

  it('has no warnings for a document whose every operation is routed', async () => {
    await expect(generate({})).resolves.toStrictEqual({ warnings: [] })
  })
})

describe('a Path Item with a $ref', () => {
  const PETS = `openapi: 3.1.0
info: { title: Pets, version: '1' }
paths:
  /pets:
    get: { responses: { '204': { description: OK } } }
    post: { responses: { '204': { description: OK } } }
components:
  pathItems:
    Read:
      get: { responses: { '204': { description: OK } } }
`
  /** `PETS` with the GET of `/pets` moved behind the `$ref` of `#/components/pathItems/Read`. */
  const REFERRED = PETS.replace(
    "    get: { responses: { '204': { description: OK } } }\n    post",
    "    $ref: '#/components/pathItems/Read'\n    post",
  )
  const IMPLEMENTED = `import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getPets = os
  .meta(openapi({ method: 'GET', path: '/pets', successStatus: 204 }))
  .handler(async () => {})

export const postPets = os
  .meta(openapi({ method: 'POST', path: '/pets', successStatus: 204 }))
  .handler(async () => {
    console.log('POST-KEEP')
  })
`

  it('keeps the handler of the method beside the $ref when GET moves behind it', async () => {
    fs.writeFileSync('pets.yaml', PETS)
    await generate({ input: 'pets.yaml' })
    fs.writeFileSync('src/handlers/pets.ts', IMPLEMENTED)
    await generate({ input: 'pets.yaml' })
    expect(read('src/handlers/pets.ts')).toBe(IMPLEMENTED)
    fs.writeFileSync('pets.yaml', REFERRED)
    await generate({ input: 'pets.yaml' })
    expect(read('src/handlers/pets.ts')).toBe(IMPLEMENTED)
  })

  it('requires the query parameter beside the $ref, as the inline Path Item does', async () => {
    const QUERY =
      '    parameters:\n      - { name: q, in: query, required: true, schema: { type: string } }\n'
    fs.writeFileSync('pets.yaml', PETS.replace('    post: ', `${QUERY}    post: `))
    await generate({ input: 'pets.yaml' })
    const inline = read('src/handlers/pets.ts')
    fs.writeFileSync('pets.yaml', REFERRED.replace('    post: ', `${QUERY}    post: `))
    await generate({ input: 'pets.yaml' })
    expect(read('src/handlers/pets.ts')).toBe(inline)
    expect(inline).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const getPets = os
  .meta(openapi({ method: 'GET', path: '/pets', successStatus: 204 }))
  .input(z.object({ q: z.string() }))
  .handler(async ({ input }) => {})

export const postPets = os
  .meta(openapi({ method: 'POST', path: '/pets', successStatus: 204, inputStructure: 'detailed' }))
  .input(z.object({ query: z.object({ q: z.string() }) }))
  .handler(async ({ input }) => {})
`)
  })

  it('fails with OpenAPIError before it writes a file when the $ref goes round in a cycle', async () => {
    fs.writeFileSync('pets.yaml', PETS)
    await generate({ input: 'pets.yaml' })
    fs.writeFileSync('src/handlers/pets.ts', IMPLEMENTED)
    const barrel = read('src/handlers/index.ts')
    fs.writeFileSync(
      'pets.yaml',
      REFERRED.replace(
        "    Read:\n      get: { responses: { '204': { description: OK } } }\n",
        "    Read: { $ref: '#/components/pathItems/Read' }\n",
      ),
    )
    const parsed = await Effect.runPromise(
      parseConfig({ input: 'pets.yaml', mode: 'server', output: '.' }),
    )
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(orpc(parsed), NodeFileSystem.layer)),
    )
    expect(error).toStrictEqual(
      new OpenAPIError({
        message:
          'cannot follow the $ref of a Path Item to a Path Item of the document:\n  paths./pets: #/components/pathItems/Read → #/components/pathItems/Read goes round in a cycle',
      }),
    )
    expect(listFiles('src')).toStrictEqual(['handlers/index.ts', 'handlers/pets.ts'])
    expect(read('src/handlers/pets.ts')).toBe(IMPLEMENTED)
    expect(read('src/handlers/index.ts')).toBe(barrel)
  })

  it('fails with OpenAPIError before it writes a file when the $ref of a response header goes round in a cycle', async () => {
    fs.writeFileSync('pets.yaml', PETS)
    await generate({ input: 'pets.yaml' })
    fs.writeFileSync('src/handlers/pets.ts', IMPLEMENTED)
    fs.writeFileSync(
      'pets.yaml',
      `${PETS.replace(
        "    post: { responses: { '204': { description: OK } } }\n",
        "    post:\n      responses:\n        '204':\n          description: OK\n          headers:\n            Location: { $ref: '#/components/headers/Link' }\n",
      )}  headers:
    Link: { $ref: '#/components/headers/Target', description: Created resource }
    Target: { $ref: '#/components/headers/Link' }
`,
    )
    const parsed = await Effect.runPromise(
      parseConfig({ input: 'pets.yaml', mode: 'server', output: '.' }),
    )
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(orpc(parsed), NodeFileSystem.layer)),
    )
    expect(error).toStrictEqual(
      new OpenAPIError({
        message:
          'cannot follow the $ref of a response header to a Header Object of the document:\n  paths./pets.post.responses.204.headers.Location: #/components/headers/Link → #/components/headers/Target → #/components/headers/Link goes round in a cycle',
      }),
    )
    expect(listFiles('src')).toStrictEqual(['handlers/index.ts', 'handlers/pets.ts'])
    expect(read('src/handlers/pets.ts')).toBe(IMPLEMENTED)
  })
})

describe('errors', () => {
  it('writes each 4xx and 5xx response as an error, and warns of each status oRPC has no code for', async () => {
    fs.writeFileSync(
      'files.yaml',
      `openapi: 3.1.0
info: { title: Files, version: '1' }
paths:
  /files/{id}:
    parameters:
      - { name: id, in: path, required: true, schema: { type: string } }
    put:
      responses:
        '204': { description: Saved }
        '423': { description: Locked }
        '404':
          description: No such file
          content:
            application/json:
              schema: { type: object, required: [id], properties: { id: { type: string } } }
        default: { description: Failed }
`,
    )

    const result = await generate({ input: 'files.yaml', mode: 'contract', output: 'api.ts' })

    expect(result).toStrictEqual({
      warnings: [
        "skipped the 423 response of PUT /files/{id}, which oRPC's COMMON_ERROR_STATUSES has no code for",
      ],
    })
    expect(read('api.ts')).toBe(`import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const contract = {
  putFilesId: oc
    .meta(
      openapi({
        method: 'PUT',
        path: '/files/{id}',
        successStatus: 204,
        successDescription: 'Saved',
      }),
    )
    .input(z.object({ id: z.string() }))
    .errors({ NOT_FOUND: { message: 'No such file', data: z.object({ id: z.string() }) } }),
} as const
`)
  })
})

describe('failures', () => {
  it('fails with OpenAPIError for a document that cannot be read', async () => {
    const config = await Effect.runPromise(
      parseConfig({ input: 'missing.yaml', mode: 'server', output: '.' }),
    )
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(orpc(config), NodeFileSystem.layer)),
    )
    expect(error).toBeInstanceOf(OpenAPIError)
  })

  it.each([
    ['the string first', ['small', 'large']],
    ['the integer first', ['large', 'small']],
  ])(
    'fails with OpenAPIError before it writes a file when the JSON media types of a body have different schemas, %s',
    async (_, order) => {
      const schemas: { [key: string]: string } = { small: 'string', large: 'integer' }
      const content = order
        .map(
          (profile) =>
            `          'application/json; profile=${profile}': { schema: { type: ${schemas[profile]} } }`,
        )
        .join('\n')
      fs.writeFileSync(
        'items.yaml',
        `openapi: 3.1.0
info: { title: Items, version: '1' }
paths:
  /items:
    post:
      requestBody:
        required: true
        content:
${content}
      responses:
        '204': { description: Done }
`,
      )
      const config = await Effect.runPromise(
        parseConfig({ input: 'items.yaml', mode: 'server', output: '.' }),
      )
      const error = await Effect.runPromise(
        Effect.flip(Effect.provide(orpc(config), NodeFileSystem.layer)),
      )
      expect(error).toStrictEqual(
        new OpenAPIError({
          message: `cannot check a request body whose JSON media types have different schemas: oRPC reads each of them as JSON, and a procedure has one input validator; give them one schema, or add an \`application/json\` media type, whose schema is the one checked, then run again:\n  paths./items.post.requestBody: ${order.map((profile) => `application/json; profile=${profile}`).join(', ')}`,
        }),
      )
      expect(fs.existsSync('src')).toBe(false)
    },
  )

  it.each([
    ['the same schema', '{ schema: { type: integer } }', 'z.int()'],
    [
      'an application/json beside them',
      '{ schema: { type: string } }\n          application/json: { schema: { type: boolean } }',
      'z.boolean()',
    ],
  ])('generates a body whose JSON media types have %s', async (_, large, expression) => {
    fs.writeFileSync(
      'items.yaml',
      `openapi: 3.1.0
info: { title: Items, version: '1' }
paths:
  /items:
    post:
      requestBody:
        required: true
        content:
          'application/json; profile=small': { schema: { type: integer } }
          'application/json; profile=large': ${large}
      responses:
        '204': { description: Done }
`,
    )
    const config = await Effect.runPromise(
      parseConfig({ input: 'items.yaml', mode: 'server', output: 'src/index.ts' }),
    )
    await Effect.runPromise(Effect.provide(orpc(config), NodeFileSystem.layer))
    expect(read('src/index.ts')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const postItems = os
  .meta(openapi({ method: 'POST', path: '/items', successStatus: 204, successDescription: 'Done' }))
  .input(${expression})
  .handler(async ({ input }) => {})
`)
  })

  it('fails with PackageError when the schemas are in another package that names none', async () => {
    fs.mkdirSync('packages/schemas', { recursive: true })
    fs.writeFileSync('packages/schemas/package.json', '{"name":"@packages/schemas"}')
    const config = await Effect.runPromise(
      parseConfig({
        input: 'openapi.yaml',
        mode: 'server',
        output: '.',
        components: { schemas: { output: 'packages/schemas/index.ts' } },
      }),
    )
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(orpc(config), NodeFileSystem.layer)),
    )
    expect(error).toStrictEqual(
      new PackageError({
        message: `${path.resolve('src/handlers')} imports the schemas from another package: set components.schemas.package to the name of the package ${path.resolve('packages/schemas/index.ts')} is written into.`,
      }),
    )
    expect(fs.existsSync('src')).toBe(false)
  })

  it('writes the handler stubs of a contract into another package: their implementer imports the contract alone', async () => {
    fs.mkdirSync('packages/api', { recursive: true })
    fs.writeFileSync('packages/api/package.json', '{"name":"@packages/api"}')
    await generate({ mode: 'contract', template: { output: 'packages/api/src' } })
    expect(read('packages/api/index.ts').split('\n')[1]).toBe(
      "import { contract } from '../../src/contract'",
    )
    expect(read('packages/api/src/posts.ts').split('\n')[0]).toBe("import { os } from '..'")
  })

  it('fails with ClientImportError when the client is in another package without client.import', async () => {
    fs.mkdirSync('web', { recursive: true })
    fs.writeFileSync('web/package.json', '{"name":"web"}')
    const config = await Effect.runPromise(
      parseConfig({
        input: 'openapi.yaml',
        mode: 'contract',
        output: '.',
        client: { output: 'web/src/client.ts' },
      }),
    )
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(orpc(config), NodeFileSystem.layer)),
    )
    expect(error).toStrictEqual(
      new ClientImportError({
        message: `${path.resolve('web/src/client.ts')} imports the contract from another package: set client.import to the name of the package ${path.resolve('src/contract.ts')} is written into.`,
      }),
    )
    expect(fs.existsSync('web/src/client.ts')).toBe(false)
  })

  it('keeps the fetch of another client written before client, and sets that of client alone', async () => {
    await generate({ mode: 'contract', client: {} })
    const preview = `export const preview = createORPCClient(
  new OpenAPILink(contract, {
    origin: 'https://preview.example',
    fetch: (url, init) => {
      console.log('preview request')
      return globalThis.fetch(url, init)
    },
  }),
)

`
    const edited = read('src/lib/client.ts').replace(
      'export const client',
      `${preview}export const client`,
    )
    fs.writeFileSync('src/lib/client.ts', edited)
    await generate({ mode: 'contract', client: {} })
    expect(read('src/lib/client.ts')).toBe(edited)
    await generate({ mode: 'contract', client: { credentials: 'omit' } })
    expect(read('src/lib/client.ts')).toBe(
      edited.replace(
        'new OpenAPILink(contract),',
        `new OpenAPILink(contract, {
    fetch: (url, init) => globalThis.fetch(url, { ...init, credentials: 'omit' }),
  }),`,
      ),
    )
  })

  it('fails with ClientLinkError before it writes the client when no one link is that of client', async () => {
    await generate({ mode: 'contract', client: {} })
    const edited = `${read('src/lib/client.ts').replace(
      'createORPCClient(\n  new OpenAPILink(contract),\n)',
      'createORPCClient(makeLink())',
    )}
function makeLink() {
  return new OpenAPILink(contract)
}

export const preview = createORPCClient(new OpenAPILink(contract))
`
    fs.writeFileSync('src/lib/client.ts', edited)
    const config = await Effect.runPromise(
      parseConfig({
        input: 'openapi.yaml',
        mode: 'contract',
        output: '.',
        client: { credentials: 'omit' },
      }),
    )
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(orpc(config), NodeFileSystem.layer)),
    )
    expect(error).toStrictEqual(
      new ClientLinkError({
        message: `cannot update ${path.resolve('src/lib/client.ts')}: it has 2 OpenAPILink, and none of them can be read as the link of \`client\`: build the link in the declaration of \`client\`, or in a const of its own that the declaration names.`,
      }),
    )
    expect(read('src/lib/client.ts')).toBe(edited)
  })
})

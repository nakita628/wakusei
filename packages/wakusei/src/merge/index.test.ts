import { describe, expect, it } from 'vite-plus/test'

import {
  exportedNames,
  generatedErrorCodes,
  isCarriedWhole,
  mergeProcedureBodies,
  mergeProcedureFile,
  procedureNames,
} from './index.js'

/** The code {@link mergeProcedureFile} merges, for a merge that names no conflict. */
function mergeCode(...args: Parameters<typeof mergeProcedureFile>) {
  const { code, conflicts } = mergeProcedureFile(...args)
  expect(conflicts).toStrictEqual([])
  return code
}

/** `getPets` as the generator writes it, with what its handler takes and its body. */
function stub(argument: string, handlerBody: string) {
  return `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(async${argument}=>${handlerBody})\n`
}

/** A `GET` procedure as the generator writes it, with the body of its handler. */
function procedure(name: string, path: string, body: string) {
  return `export const ${name}=os.meta(openapi({method:"GET",path:"${path}"})).handler(async()=>{${body}})`
}

describe('mergeProcedureFile', () => {
  it('should preserve existing handler body', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return db.posts.findMany()})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return db.posts.findMany()})\n",
    )
  })

  it('should not preserve stub handler body', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number()})).handler(async({input})=>{})\n",
    )
  })

  it('should add new procedures from generated', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return []})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{})

export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return []})\n" +
        '\n' +
        "export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{})\n",
    )
  })

  it('should remove deleted procedures', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return []})

export const oldProc=os.route({method:'GET',path:'/old'}).input(z.object({})).handler(async({input})=>{return 'old'})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return []})\n",
    )
  })

  it('should preserve user imports', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'
import {db} from '../db.js'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return db.find()})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        "import {db} from '../db.js'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return db.find()})\n",
    )
  })

  it('should preserve .use() before .route()', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.use(authMiddleware).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return db.find()})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(authMiddleware).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return db.find()})\n",
    )
  })

  it('should preserve .use() between .input() and .output()', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).use(logMiddleware,input=>input).output(z.object({items:z.array(z.string())})).handler(async({input})=>{return {items:[]}})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).output(z.object({items:z.array(z.string())})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).use(logMiddleware,input=>input).output(z.object({items:z.array(z.string())})).handler(async({input})=>{return {items:[]}})\n",
    )
  })

  it('should preserve multiple chained .use() calls', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.use(auth).use(rateLimit).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return []})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(auth).use(rateLimit).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return []})\n",
    )
  })

  it('should preserve .callable() after .handler()', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return result}).callable()
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return result}).callable()\n",
    )
  })

  it('should preserve .callable().actionable() after .handler()', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{return db.create(input)}).callable().actionable()
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{return db.create(input)}).callable().actionable()\n",
    )
  })

  it('should preserve .use() + handler body + .callable() together', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return impl}).callable()
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return impl}).callable()\n",
    )
  })

  it('should preserve .use() and .callable() even when handler body is stub', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{}).callable()
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})
`
    const result = mergeCode(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{}).callable()\n",
    )
  })

  it('should be idempotent: merge result merged again yields same result', () => {
    const userEdited = `import {os} from '@orpc/server'
import * as z from 'zod/v4'
import {db} from '../db.js'

export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return db.posts.findMany()}).callable()
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})
`
    const first = mergeCode(userEdited, generated)
    const second = mergeCode(first, generated)
    expect(second).toBe(first)
  })

  it('should be idempotent for stub-only procedures', () => {
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{})
`
    const first = mergeCode(generated, generated)
    const second = mergeCode(first, generated)
    expect(second).toBe(first)
  })

  it('should update input/output on spec change while preserving user customizations', () => {
    const userEdited = `import {os} from '@orpc/server'
import * as z from 'zod/v4'
import {db} from '../db.js'

export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).use(logMiddleware,input=>input).output(z.array(z.string())).handler(async({input})=>{return db.find()}).callable()
`
    const generatedV2 = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional(),cursor:z.string().optional()})).output(z.object({items:z.array(z.string()),next:z.string().optional()})).handler(async({input})=>{})
`
    const first = mergeCode(userEdited, generatedV2)
    expect(first).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        "import {db} from '../db.js'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional(),cursor:z.string().optional()})).use(logMiddleware,input=>input).output(z.object({items:z.array(z.string()),next:z.string().optional()})).handler(async({input})=>{return db.find()}).callable()\n",
    )
    const second = mergeCode(first, generatedV2)
    expect(second).toBe(first)
  })

  it('keeps a .use() whose following call is gone, before the next generated call there is', () => {
    const userEdited = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).use(trace).output(z.string()).handler(async()=>{return 'ok'})
`
    // The response lost its schema, so the procedure has no `.output()` any more.
    const generated = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{})
`
    const first = mergeCode(userEdited, generated)
    expect(first).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).use(trace).handler(async()=>{return 'ok'})\n`,
    )
    expect(mergeCode(first, generated)).toBe(first)
  })

  it('keeps a .use() before an input that is gone, before the output, or else the handler', () => {
    const userEdited = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).use(auth).input(z.object({q:z.string()})).output(z.string()).handler(async({input})=>{return input.q})
`
    const withOutput = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).output(z.string()).handler(async()=>{})
`
    expect(mergeCode(userEdited, withOutput)).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).use(auth).output(z.string()).handler(async()=>{return input.q})\n`,
    )
    const withoutOutput = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{})
`
    expect(mergeCode(userEdited, withoutOutput)).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).use(auth).handler(async()=>{return input.q})\n`,
    )
  })

  it('keeps each .use() once and in its order when the calls they stood before are all gone', () => {
    const userEdited = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).use(a).input(z.object({q:z.string()})).use(b).use(c).output(z.string()).use(d).handler(async()=>{return 'ok'})
`
    const generated = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{})
`
    const first = mergeCode(userEdited, generated)
    expect(first).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).use(a).use(b).use(c).use(d).handler(async()=>{return 'ok'})\n`,
    )
    expect(mergeCode(first, generated)).toBe(first)
  })

  it('keeps three .use() calls in a row before the call they stood before', () => {
    const userEdited = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).input(z.object({})).use(a).use(b).use(c).output(z.string()).handler(async()=>{return 'ok'})
`
    const generated = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).input(z.object({q:z.string()})).output(z.string()).handler(async({input})=>{})
`
    expect(mergeCode(userEdited, generated)).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).input(z.object({q:z.string()})).use(a).use(b).use(c).output(z.string()).handler(async({input})=>{return 'ok'})\n`,
    )
  })

  it('takes a .use() inside the handler body for none of the chain, and one after .handler() once', () => {
    const userEdited = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{return app.use(cache)}).use(after)
`
    const generated = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).output(z.string()).handler(async()=>{})
`
    expect(mergeCode(userEdited, generated)).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).output(z.string()).handler(async()=>{return app.use(cache)}).use(after)\n`,
    )
  })

  it('should add new procedures from updated spec while preserving existing customizations', () => {
    const userEdited = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return db.find()})
`
    const generatedV2 = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})

export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{})
`
    const first = mergeCode(userEdited, generatedV2)
    expect(first).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return db.find()})\n" +
        '\n' +
        "export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{})\n",
    )
    const second = mergeCode(first, generatedV2)
    expect(second).toBe(first)
  })

  it('should preserve customized procedure and leave stub unchanged across re-generations', () => {
    const userEdited = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{return db.find()}).callable()

export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{})
`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{})

export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string(),body:z.string()})).handler(async({input})=>{})
`
    const first = mergeCode(userEdited, generated)
    expect(first).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return db.find()}).callable()\n" +
        '\n' +
        "export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string(),body:z.string()})).handler(async({input})=>{})\n",
    )
    const second = mergeCode(first, generated)
    expect(second).toBe(first)
  })

  it('drops an import from a managed module the generated file no longer imports', () => {
    const existing = `import {os} from '@orpc/server'
import {PostSchema} from '@/schemas'
import {db} from '../db.js'

export const listPosts=os.route({method:'GET',path:'/posts'}).output(PostSchema).handler(async({input})=>{return db.find()})
`
    const generated = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{})
`
    expect(mergeCode(existing, generated, new Set(['@/schemas']))).toBe(
      "import {os} from '@orpc/server'\n" +
        "import {db} from '../db.js'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{return db.find()})\n",
    )
  })

  it('keeps the implement(contract) preamble of a contract handler file', () => {
    const existing = `import {implement} from '@orpc/server'
import {contract} from '../contract'

const os=implement(contract)

export const getPosts=os.getPosts.use(auth).handler(async({input})=>{return []})
export const postPosts=os.postPosts.handler(async({input})=>{})
`
    const generated = `import {implement} from '@orpc/server'
import {contract} from '../contract'

const os=implement(contract)

export const getPosts=os.getPosts.handler(async({input})=>{})
export const postPosts=os.postPosts.handler(async({input})=>{})
`
    expect(mergeCode(existing, generated, new Set(['../contract']))).toBe(
      "import {implement} from '@orpc/server'\n" +
        "import {contract} from '../contract'\n" +
        '\n' +
        'const os=implement(contract)\n' +
        '\n' +
        'export const getPosts=os.getPosts.use(auth).handler(async({input})=>{return []})\n' +
        '\n' +
        'export const postPosts=os.postPosts.handler(async({input})=>{})\n',
    )
  })

  it('keeps a helper and a specifier added to an import the generator writes', () => {
    const existing = `import { openapi } from '@orpc/openapi'
import { ORPCError, os } from '@orpc/server'
import * as z from 'zod'

function names() {
  return ['a', 'b']
}

export const getItems = os
  .meta(openapi({ method: 'GET', path: '/items', successDescription: 'Items' }))
  .output(z.array(z.string()))
  .handler(async () => {
    const list = names()
    if (list.length === 0) throw new ORPCError('NOT_FOUND')
    return list
  })
`
    const generated = `import {os} from '@orpc/server'
import {openapi} from '@orpc/openapi'
import * as z from 'zod'

export const getItems=os.meta(openapi({method:"GET",path:"/items",successDescription:"Items"})).output(z.array(z.string())).handler(async()=>{})
`
    const first = mergeCode(existing, generated)
    expect(first).toBe(
      "import {os,ORPCError} from '@orpc/server'\n" +
        "import {openapi} from '@orpc/openapi'\n" +
        "import * as z from 'zod'\n" +
        '\n' +
        'function names() {\n' +
        "  return ['a', 'b']\n" +
        '}\n' +
        '\n' +
        'export const getItems=os.meta(openapi({method:"GET",path:"/items",successDescription:"Items"})).output(z.array(z.string())).handler(async()=>{\n' +
        '    const list = names()\n' +
        "    if (list.length === 0) throw new ORPCError('NOT_FOUND')\n" +
        '    return list\n' +
        '  })\n',
    )
    expect(mergeCode(first, generated)).toBe(first)
  })

  describe('a new procedure named like code of the file', () => {
    const PETS = `export const getPets = os
  .meta(openapi({ method: 'GET', path: '/pets' }))
  .handler(async () => {
    return getPetsCount()
  })
`
    const IMPORTS = "import {os} from '@orpc/server'\nimport {openapi} from '@orpc/openapi'"
    const existingOf = (imports: string, helper: string) =>
      `import { os } from '@orpc/server'\nimport { openapi } from '@orpc/openapi'\n${imports}\n${helper}\n\n${PETS}`
    /** `getPets` and the new procedure `name` of `path`, as the generator writes them. */
    const generatedOf = (name: string, path: string) =>
      `${IMPORTS}\n\n${procedure('getPets', '/pets', '')}\n\n${procedure(name, path, '')}\n`

    it.each([
      ['an exported helper', '', "export const getPetsCount = () => ['Milo', 'Luna'].length"],
      ['a function', '', "function getPetsCount() {\n  return ['Milo', 'Luna'].length\n}"],
      ['an import of a module of its own', "import { getPetsCount } from '../count'\n", ''],
    ])('names it, and answers the file as it is, for %s', (_, imports, helper) => {
      const existing = existingOf(imports, helper)
      expect(
        mergeProcedureFile(existing, generatedOf('getPetsCount', '/pets/count')),
      ).toStrictEqual({
        code: existing,
        conflicts: ['getPetsCount'],
      })
    })

    it('keeps the helper when the new procedure takes another name', () => {
      const helper = "export const getPetsCount = () => ['Milo', 'Luna'].length"
      expect(mergeCode(existingOf('', helper), generatedOf('getPetsInfo', '/pets/info'))).toBe(
        `${IMPORTS}\n\n${helper}\n\n${procedure('getPets', '/pets', '\n    return getPetsCount()\n  ')}\n\n${procedure('getPetsInfo', '/pets/info', '')}\n`,
      )
    })
  })

  it('keeps a side-effect import of a package the generator imports from', () => {
    const existing = `import {os} from '@orpc/server'
import '@orpc/server/extensions/callable'

${stub('()', '{return []}').trimEnd()}.callable()
`
    const generated = `import {os} from '@orpc/server'

${stub('()', '{}')}`
    expect(mergeCode(existing, generated)).toBe(
      "import {os} from '@orpc/server'\n" +
        "import '@orpc/server/extensions/callable'\n" +
        '\n' +
        `${stub('()', '{return []}').trimEnd()}.callable()\n`,
    )
  })

  it('drops a specifier of a module the generator owns once no code reads it', () => {
    const existing = `import {ORPCError, os} from '@orpc/server'
import {PetSchema} from '../schemas'

${stub('()', '{return []}')}
${procedure('getPetById', '/pets/{id}', "throw new ORPCError('NOT_FOUND')")}
`
    const generated = `import {os} from '@orpc/server'

${stub('()', '{}')}`
    expect(mergeCode(existing, generated, new Set(['../schemas']))).toBe(
      `import {os} from '@orpc/server'\n\n${stub('()', '{return []}')}`,
    )
  })

  it('keeps each statement of the user with its comments, before the procedure that followed it', () => {
    const existing = `import {os} from '@orpc/server'

/** The page size. */
const PAGE = 10

${procedure('getPets', '/pets', 'return all().slice(0, PAGE)')}

// Builds the list.
function all() {
  return []
} // in memory

${procedure('getPetById', '/pets/{id}', 'return all()[0]')}

export const names = { getPets, getPetById }
`
    // The document lists `/pets/{id}` first now, and has a new path.
    const generated = `import {os} from '@orpc/server'

${procedure('getPetById', '/pets/{id}', '')}
${procedure('getOwners', '/owners', '')}
${procedure('getPets', '/pets', '')}
`
    const first = mergeCode(existing, generated)
    expect(first).toBe(
      "import {os} from '@orpc/server'\n" +
        '\n' +
        '/** The page size. */\n' +
        'const PAGE = 10\n' +
        '\n' +
        '// Builds the list.\n' +
        'function all() {\n' +
        '  return []\n' +
        '} // in memory\n' +
        '\n' +
        `${procedure('getPetById', '/pets/{id}', 'return all()[0]')}\n` +
        '\n' +
        `${procedure('getOwners', '/owners', '')}\n` +
        '\n' +
        `${procedure('getPets', '/pets', 'return all().slice(0, PAGE)')}\n` +
        '\n' +
        'export const names = { getPets, getPetById }\n',
    )
    expect(mergeCode(first, generated)).toBe(first)
  })

  it('keeps the statements of a file that has no procedures yet', () => {
    const generated = `import {os} from '@orpc/server'

${procedure('getPets', '/pets', '')}
`
    expect(mergeCode('const PAGE = 10\n', generated)).toBe(
      "import {os} from '@orpc/server'\n" +
        '\n' +
        'const PAGE = 10\n' +
        '\n' +
        `${procedure('getPets', '/pets', '')}\n`,
    )
  })

  it('keeps a builder of the template declared from implement(contract) instead of its own', () => {
    const existing = `import { implement } from '@orpc/server'

import { contract } from '../contract'

const os = implement(contract).$context<{ headers: Headers }>()

export const getItems = os.getItems.handler(async ({ context }) => [context.headers.get('x-user') ?? 'anonymous'])
`
    const generated = `import {implement} from '@orpc/server'
import {contract} from '../contract'

const os=implement(contract)

export const getItems=os.getItems.handler(async()=>{})
`
    const first = mergeCode(existing, generated, new Set(['../contract']))
    expect(first).toBe(
      "import {implement} from '@orpc/server'\n" +
        "import {contract} from '../contract'\n" +
        '\n' +
        'const os = implement(contract).$context<{ headers: Headers }>()\n' +
        '\n' +
        "export const getItems=os.getItems.handler(async ({ context }) => [context.headers.get('x-user') ?? 'anonymous'])\n",
    )
    expect(mergeCode(first, generated, new Set(['../contract']))).toBe(first)
  })

  it('writes no import of a name the user imports from a module of their own', () => {
    const existing = `import {os} from '../orpc'

${stub('({context})', '{return context.pets}')}`
    const generated = `import {os} from '@orpc/server'

${stub('()', '{}')}`
    expect(mergeCode(existing, generated)).toBe(
      `import {os} from '../orpc'\n\n${stub('({context})', '{return context.pets}')}`,
    )
  })

  it('keeps a type-only import and one beside a namespace import as declarations of their own', () => {
    const existing = `import type {Context} from '@orpc/server'
import {os} from '@orpc/server'
import * as z from 'zod'
import {ZodError} from 'zod'

function read(context: Context) {
  return context instanceof ZodError ? [] : [z.string()]
}

${stub('()', '{return read({})}')}`
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod'

${stub('()', '{}')}`
    expect(mergeCode(existing, generated)).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod'\n" +
        "import type {Context} from '@orpc/server'\n" +
        "import {ZodError} from 'zod'\n" +
        '\n' +
        'function read(context: Context) {\n' +
        '  return context instanceof ZodError ? [] : [z.string()]\n' +
        '}\n' +
        `\n${stub('()', '{return read({})}')}`,
    )
  })

  it('keeps the builder a chain starts from and .errors(), and drops the import nothing reads', () => {
    const existing = `import { openapi } from '@orpc/openapi'
import * as z from 'zod'

import { base } from '../orpc'

export const getItems = base
  .meta(openapi({ method: 'GET', path: '/items', successDescription: 'Items' }))
  .errors({ UNAUTHORIZED: {} })
  .output(z.array(z.string()))
  .handler(async ({ context, errors }) => {
    if (!context.headers.has('authorization')) throw errors.UNAUTHORIZED()
    return ['a']
  })
`
    const generated = `import {os} from '@orpc/server'
import {openapi} from '@orpc/openapi'
import * as z from 'zod'

export const getItems=os.meta(openapi({method:"GET",path:"/items",successDescription:"Items"})).output(z.array(z.string())).handler(async()=>{})
`
    const first = mergeCode(existing, generated)
    expect(first).toBe(
      "import {openapi} from '@orpc/openapi'\n" +
        "import * as z from 'zod'\n" +
        "import { base } from '../orpc'\n" +
        '\n' +
        'export const getItems=base.meta(openapi({method:"GET",path:"/items",successDescription:"Items"})).errors({ UNAUTHORIZED: {} }).output(z.array(z.string())).handler(async ({ context, errors }) => {\n' +
        "    if (!context.headers.has('authorization')) throw errors.UNAUTHORIZED()\n" +
        "    return ['a']\n" +
        '  })\n',
    )
    expect(mergeCode(first, generated)).toBe(first)
  })

  it('keeps a call the generator does not write before the next generated call when its own is gone', () => {
    const existing = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).$meta<{ cache: true }>({ cache: true }).output(z.string()).handler(async()=>{return 'ok'})
`
    const generated = `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{})
`
    expect(mergeCode(existing, generated)).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).$meta<{ cache: true }>({ cache: true }).handler(async()=>{return 'ok'})\n`,
    )
  })

  it('keeps a builder of the user on a procedure whose handler is still the stub', () => {
    const existing = `import {base} from '../orpc'

export const getPets=base.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{})
`
    const generated = `import {os} from '@orpc/server'

${stub('()', '{}')}`
    expect(mergeCode(existing, generated)).toBe(
      "import {base} from '../orpc'\n" +
        '\n' +
        'export const getPets=base.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{})\n',
    )
  })

  it('keeps the builder a procedure of a template starts from', () => {
    const existing = `import { implement } from '@orpc/server'
import { contract } from '../contract'
import { auth } from '../auth'

const os = implement(contract)
const authed = os.use(auth)

export const getItems = authed.getItems.handler(async () => ['a'])
export const postItems = os.postItems.handler(async ({ input }) => input)
`
    const generated = `import {implement} from '@orpc/server'
import {contract} from '../contract'

const os=implement(contract)

export const getItems=os.getItems.handler(async()=>{})
export const postItems=os.postItems.handler(async({input})=>{})
`
    expect(mergeCode(existing, generated, new Set(['../contract']))).toBe(
      "import {implement} from '@orpc/server'\n" +
        "import {contract} from '../contract'\n" +
        "import { auth } from '../auth'\n" +
        '\n' +
        'const os=implement(contract)\n' +
        '\n' +
        'const authed = os.use(auth)\n' +
        '\n' +
        "export const getItems=authed.getItems.handler(async()=>['a'])\n" +
        '\n' +
        'export const postItems=os.postItems.handler(async({input})=>input)\n',
    )
  })

  it('drops the builder of a template no procedure reads any more, with its imports', () => {
    const existing = `import { implement } from '@orpc/server'
import { contract } from '../contract'

export const getItems = implement(contract).$context<{ headers: Headers }>().getItems.handler(async ({ context }) => [context.headers.get('x-user')])
`
    const generated = `import {implement} from '@orpc/server'
import {contract} from '../contract'

const os=implement(contract)

export const getItems=os.getItems.handler(async()=>{})
`
    expect(mergeCode(existing, generated, new Set(['../contract']))).toBe(
      "import {implement} from '@orpc/server'\n" +
        "import {contract} from '../contract'\n" +
        '\n' +
        "export const getItems=implement(contract).$context<{ headers: Headers }>().getItems.handler(async ({ context }) => [context.headers.get('x-user')])\n",
    )
  })

  it('takes an empty block for the stub, however it is formatted', () => {
    const generated = `import {os} from '@orpc/server'

${stub('({input})', '{}')}`
    const formatted = `import { os } from "@orpc/server";

export const getPets = os
  .meta(openapi({ method: "GET", path: "/pets" }))
  .handler(async () => {
  });
`
    expect(mergeCode(formatted, generated)).toBe(generated)
  })

  it('writes the stub of an earlier version, which throws NOT_IMPLEMENTED, as an empty one, without the ORPCError it read', () => {
    const generated = `import {os} from '@orpc/server'

${stub('()', '{}')}`
    const formatted = `import { os, ORPCError } from "@orpc/server";

export const getPets = os
  .meta(openapi({ method: "GET", path: "/pets" }))
  .handler(async () => {
    throw new ORPCError("NOT_IMPLEMENTED");
  });
`
    expect(mergeCode(formatted, generated)).toBe(generated)
    expect(
      mergeCode(
        `import {os,ORPCError} from '@orpc/server'\n\n${stub('()', "{throw new ORPCError('NOT_IMPLEMENTED')}")}`,
        generated,
      ),
    ).toBe(generated)
  })

  it('returns the generated file as is when the existing one has no procedures', () => {
    const generated = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{})
`
    expect(mergeCode('// emptied by hand\n', generated)).toBe(generated)
  })

  it('leaves an existing file that does not parse as it is', () => {
    const existing = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{return db.posts.findMany(
`
    const generated = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{})
`
    expect(mergeCode(existing, generated)).toBe(existing)
  })

  it('keeps comments and formatting inside a handler body', () => {
    const existing = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async ({ input }) => {
  // the newest first
  return db.posts.findMany({ orderBy: { id: 'desc' } })
})
`
    const generated = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{})
`
    expect(mergeCode(existing, generated)).toBe(`import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{
  // the newest first
  return db.posts.findMany({ orderBy: { id: 'desc' } })
})
`)
  })

  it.each([
    ['a reference to a function', 'myHandler'],
    ['a function expression', 'async function ({ input }) { return readA(input) }'],
    ['parameters of its own', 'async ({ input, context }) => { return readA(input, context) }'],
    ['an expression body after parameters of its own', 'async ({ context }) => readA(context)'],
    ['a function that is not async', '() => readA()'],
  ])('keeps a handler that is %s as it is written, on every run', (_, handler) => {
    const generated =
      'export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(async()=>{})\n'
    const first = mergeCode(generated.replace('async()=>{}', handler), generated)
    expect(first).toBe(
      `export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).handler(${handler})\n`,
    )
    expect(mergeCode(first, generated)).toBe(first)
  })

  it.each([
    ['an expression', 'readA()'],
    ['a block', '{ return readA() }'],
    ['a block with only a comment', '{\n  // not yet\n}'],
  ])('keeps a body that is %s, under the argument the document asks for', (_, body) => {
    const existing = `export const getPets = os.meta(openapi({ method: "GET", path: "/pets" })).handler(async () => ${body})\n`
    expect(mergeCode(existing, stub('()', '{}'))).toBe(stub('()', body))
    // The operation gains an input: the handler takes it, and keeps its body.
    const first = mergeCode(existing, stub('({input})', '{}'))
    expect(first).toBe(stub('({input})', body))
    expect(mergeCode(first, stub('({input})', '{}'))).toBe(first)
  })

  it('writes the argument of a stub again, so that it follows the document', () => {
    const existing =
      'export const getPets = os.meta(openapi({ method: "GET", path: "/pets" })).handler(async () => {})\n'
    const generated =
      'export const getPets=os.meta(openapi({method:"GET",path:"/pets"})).input(z.object({limit:z.number()})).handler(async({input})=>{})\n'
    expect(mergeCode(existing, generated)).toBe(generated)
  })
})

/** `getItems` as the generator writes it, with its `.errors()` and the body of its handler. */
function items(errors: string, body = '') {
  return `export const getItems=os.meta(openapi({method:"GET",path:"/items"})).output(ItemSchema)${errors}.handler(async()=>{${body}})\n`
}

describe('mergeProcedureFile with the errors of the document', () => {
  it('writes the errors again as the document gives them, and keeps the handler', () => {
    const existing = items('.errors({NOT_FOUND:{message:"Old"}})', "return {id:'a'}")
    const generated = items('.errors({NOT_FOUND:{message:"No such item"},CONFLICT:{}})')
    const merged = mergeCode(existing, generated)
    expect(merged).toBe(
      items('.errors({NOT_FOUND:{message:"No such item"},CONFLICT:{}})', "return {id:'a'}"),
    )
    expect(mergeCode(merged, generated)).toBe(merged)
  })

  it("keeps an .errors() of the user's where it stands, without the codes the document gives", () => {
    const existing = `export const getItems = base
  .meta(openapi({ method: 'GET', path: '/items' }))
  .errors({ UNAUTHORIZED: {}, NOT_FOUND: { message: 'Mine' } })
  .output(ItemSchema)
  .handler(async ({ errors }) => {
    throw errors.UNAUTHORIZED()
  })
`
    const generated = items('.errors({NOT_FOUND:{message:"No such item",data:ErrorSchema}})')
    const merged = mergeCode(existing, generated)
    expect(merged).toBe(
      'export const getItems=base.meta(openapi({method:"GET",path:"/items"})).errors({ UNAUTHORIZED: {} }).output(ItemSchema).errors({NOT_FOUND:{message:"No such item",data:ErrorSchema}}).handler(async ({ errors }) => {\n' +
        '    throw errors.UNAUTHORIZED()\n' +
        '  })\n',
    )
    expect(mergeCode(merged, generated)).toBe(merged)
  })

  it('keeps the comments of what is left, a spread, and an argument that is no object literal', () => {
    const existing = items(
      `.errors({
  // the document's
  NOT_FOUND: {},
  // ours
  RATE_LIMITED: { data: RetrySchema },
}).errors({ NOT_FOUND: {}, /* also ours */ TEAPOT: {} }).errors({ ...shared, CONFLICT: {} }).errors(more)`,
      'return read()',
    )
    const generated = items('.errors({NOT_FOUND:{},CONFLICT:{}})')
    expect(mergeCode(existing, generated)).toBe(
      items(
        `.errors({NOT_FOUND:{},CONFLICT:{}}).errors({
  // ours
  RATE_LIMITED: { data: RetrySchema }
}).errors({ /* also ours */ TEAPOT: {} }).errors({ ...shared }).errors(more)`,
        'return read()',
      ),
    )
  })

  it("keeps an error the document no longer gives, as it cannot be told from one of the user's", () => {
    const existing = items('.errors({NOT_FOUND:{message:"Gone"}})', "return {id:'a'}")
    expect(mergeCode(existing, items(''))).toBe(existing)
  })
})

describe('mergeProcedureFile on paths that spell the same name', () => {
  const EXISTING = `${procedure('getUsersMyProfile', '/users/my-profile', 'return readA()')}

${procedure('getUsersMyProfile2', '/users/my_profile', 'return readB()')}
`

  it('keeps the handler of the remaining path when the one that held the name is deleted', () => {
    expect(
      mergeCode(EXISTING, `${procedure('getUsersMyProfile', '/users/my_profile', '')}\n`),
    ).toBe(`${procedure('getUsersMyProfile', '/users/my_profile', 'return readB()')}\n`)
  })

  it('keeps each handler on its path when a new path takes the name', () => {
    const existing = `${procedure('getUsersMyProfile', '/users/my_profile', 'return readB()')}\n`
    const generated = `${procedure('getUsersMyProfile', '/users/my-profile', '')}

${procedure('getUsersMyProfile2', '/users/my_profile', '')}
`
    expect(mergeCode(existing, generated))
      .toBe(`${procedure('getUsersMyProfile', '/users/my-profile', '')}

${procedure('getUsersMyProfile2', '/users/my_profile', 'return readB()')}
`)
  })

  it('reads the route of a formatted file, and the `.route()` of one written for oRPC 1', () => {
    const existing = `export const getUsersMyProfile = os
  .route({ method: 'GET', path: '/users/my-profile' })
  .handler(async () => {
    return readA()
  })

export const getUsersMyProfile2 = os
  .meta(openapi({ 'method': 'get', "path": '/users/my_profile' }))
  .handler(async () => readB())
`
    expect(
      mergeCode(existing, `${procedure('getUsersMyProfile', '/users/my_profile', '')}\n`),
    ).toBe(
      'export const getUsersMyProfile=os.meta(openapi({method:"GET",path:"/users/my_profile"})).handler(async()=>readB())\n',
    )
  })

  it('goes by the name when no existing procedure declares the route', () => {
    // A new prefix moves every route; the names stay.
    const generated = `${procedure('getUsersMyProfile', '/v2/users/my-profile', '')}

${procedure('getUsersMyProfile2', '/v2/users/my_profile', '')}
`
    expect(mergeCode(EXISTING, generated))
      .toBe(`${procedure('getUsersMyProfile', '/v2/users/my-profile', 'return readA()')}

${procedure('getUsersMyProfile2', '/v2/users/my_profile', 'return readB()')}
`)
  })
})

describe('mergeProcedureFile with retired statements', () => {
  const generated = "import {os} from '..'\n\nexport const getA=os.getA.handler(async()=>{})\n"
  const retired = ['const os=implement(contract)']

  it('drops a statement the generator wrote before, and the imports only it read', () => {
    const existing =
      "import { implement } from '@orpc/server'\nimport { contract } from '../contract'\n\nconst os = implement(contract);\n\nexport const getA = os.getA.handler(async () => {\n  return 'a'\n})\n"
    expect(mergeCode(existing, generated, new Set(['../contract', '..']), retired)).toBe(
      "import {os} from '..'\n\nexport const getA=os.getA.handler(async()=>{\n  return 'a'\n})\n",
    )
  })

  it('keeps one the user changed, which then declares the os the procedures start from', () => {
    const existing =
      "import { implement } from '@orpc/server'\nimport { contract } from '../contract'\n\nconst os = implement(contract).$context<{ user: string }>()\n\nexport const getA = os.getA.handler(async () => {\n  return 'a'\n})\n"
    expect(mergeCode(existing, generated, new Set(['../contract', '..']), retired)).toBe(
      "import { implement } from '@orpc/server'\nimport { contract } from '../contract'\n\nconst os = implement(contract).$context<{ user: string }>()\n\nexport const getA=os.getA.handler(async()=>{\n  return 'a'\n})\n",
    )
  })
})

describe('mergeProcedureFile of a module that owns its declarations', () => {
  const generated =
    "import * as z from 'zod'\n\nexport const PetSchema=z.object({name:z.string()})\n\nexport type Pet=z.infer<typeof PetSchema>\n\nexport const getPets=os.getPets.output(PetSchema).handler(async()=>{})\n"
  /** A file that holds `PetSchema`, `statements` and `getPets`, merged with `generated`. */
  const merge = (statements: string) =>
    mergeProcedureFile(
      `import * as z from 'zod'\n\nexport const PetSchema = z.object({ name: z.string() })\n\n${statements}\n\nexport const getPets = os.getPets.output(PetSchema).handler(async () => {})\n`,
      generated,
      new Set(),
      [],
      true,
    )

  it('writes again a type as the generator writes it', () => {
    expect(merge('export type Pet = z.infer<typeof PetSchema>')).toStrictEqual({
      code: generated,
      conflicts: [],
    })
  })

  it.each([
    ['an interface', 'interface Pet {\n  name: string\n}'],
    ['a type it does not export', 'type Pet = z.infer<typeof PetSchema>'],
    ['an exported type of its own', 'export type Pet = { name: string; extra: number }'],
    ['a class', 'class Pet {}'],
    ['an enum', 'enum Pet {\n  A,\n}'],
    ['a namespace', 'namespace Pet {\n  export const a = 1\n}'],
  ])('names a conflict for %s of the user under the name of its type', (_, statements) => {
    expect(merge(statements).conflicts).toStrictEqual(['Pet'])
  })

  it('keeps a value of the user under the name of its type, which a type does not take', () => {
    expect(merge("export const Pet = { kind: 'dog' }")).toStrictEqual({
      code: generated.replace(
        '\n\nexport const getPets',
        "\n\nexport const Pet = { kind: 'dog' }\n\nexport const getPets",
      ),
      conflicts: [],
    })
  })

  const NODE =
    'import * as z from \'zod\'\n\nexport type Node={"next"?:(Node)[]}\n\nexport const NodeSchema:z.ZodType<Node>=z.object({next:z.array(z.lazy(() => NodeSchema)).exactOptional()})\n\nexport const getNodes=os.getNodes.output(NodeSchema).handler(async()=>{})\n'

  it('writes again the type of a recursive schema the document changed, which its schema reads', () => {
    const existing =
      "import * as z from 'zod'\n\nexport type Node = { children?: Node[] }\n\nexport const NodeSchema: z.ZodType<Node> = z.object({\n  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),\n})\n\nexport const getNodes = os.getNodes.output(NodeSchema).handler(async () => {})\n"
    expect(mergeProcedureFile(existing, NODE, new Set(), [], true)).toStrictEqual({
      code: NODE,
      conflicts: [],
    })
  })

  // As wakusei wrote it with oas-truth 0.24, for a document that has changed since.
  const EARLIER =
    "import * as z from 'zod'\n\ntype NodeType = { children?: NodeType[] }\n\nexport const NodeSchema: z.ZodType<NodeType> = z.object({\n  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),\n})\n\nexport type NodeSchema = z.infer<typeof NodeSchema>\n\nexport const getNodes = os.getNodes.output(NodeSchema).handler(async () => {})\n"
  const retired = ['export type NodeSchema=z.infer<typeof NodeSchema>']

  it('drops the types an earlier version wrote beside a recursive schema, whatever they read', () => {
    expect(mergeProcedureFile(EARLIER, NODE, new Set(), retired, true)).toStrictEqual({
      code: NODE,
      conflicts: [],
    })
  })

  it('keeps such a type when code of the user reads it', () => {
    const existing = EARLIER.replace(
      'export const getNodes',
      'const roots: NodeType[] = []\n\nexport const getNodes',
    )
    expect(mergeProcedureFile(existing, NODE, new Set(), retired, true)).toStrictEqual({
      code: NODE.replace(
        '\n\nexport const getNodes',
        '\n\ntype NodeType = { children?: NodeType[] }\n\nconst roots: NodeType[] = []\n\nexport const getNodes',
      ),
      conflicts: [],
    })
  })
})

describe('exportedNames', () => {
  it('reads the values a module exports, declared, listed or re-exported', () => {
    expect(
      exportedNames(
        "export const os = implement(contract)\nexport function serve() {}\nconst a = 1\nexport { a as b, a as 'c' }\nexport { d } from './d'\n",
      ),
    ).toStrictEqual(new Set(['os', 'serve', 'b', 'c', 'd']))
  })

  it('leaves out types and what export * brings', () => {
    expect(
      exportedNames(
        "export type os = string\nexport type { e } from './e'\nexport { type f } from './f'\nexport * from './g'\n",
      ),
    ).toStrictEqual(new Set())
  })

  it('is undefined for a module that does not parse', () => {
    expect(exportedNames('export const os =\n')).toBeUndefined()
  })
})

describe('procedureNames', () => {
  it('answers the exported consts of a file', () => {
    expect(
      procedureNames(
        "import {os} from '@orpc/server'\nconst local=1\nexport const getA=os.handler(async()=>{})\nexport const getB=os.handler(async()=>{})\n",
      ),
    ).toStrictEqual(new Set(['getA', 'getB']))
  })

  it('answers undefined for a file that does not parse', () => {
    expect(procedureNames('export const = ;')).toBeUndefined()
  })
})

describe('mergeProcedureBodies', () => {
  const CODE = `import {os} from '@orpc/server'
import {db} from '../db'

export const getA=os.route({method:'GET',path:'/a'}).handler(async({input})=>{return db.a()})

export const getB=os.route({method:'GET',path:'/b'}).handler(async({input})=>{})
`

  it('carries the builder a chain starts from and a call the generator does not write', () => {
    const existing = `import {base} from '../orpc'

export const getB=base.route({method:'GET',path:'/b'}).errors({NOT_FOUND:{}}).handler(async({input})=>{})
`
    expect(mergeProcedureBodies(existing, CODE).code).toBe(`import {os} from '@orpc/server'
import {db} from '../db'
import {base} from '../orpc'

export const getA=os.route({method:'GET',path:'/a'}).handler(async({input})=>{return db.a()})

export const getB=base.route({method:'GET',path:'/b'}).errors({NOT_FOUND:{}}).handler(async({input})=>{})
`)
    expect(isCarriedWhole(existing, [mergeProcedureBodies(existing, CODE).code])).toBe(true)
  })

  it('drops an import of the generator that nothing reads once the carried procedures take their places', () => {
    const code = `import {os} from '@orpc/server'

export const getB=os.route({method:'GET',path:'/b'}).handler(async({input})=>{})
`
    const existing = `import {base} from '../orpc'

export const getB=base.route({method:'GET',path:'/b'}).handler(async({input})=>{return 'b'})
`
    expect(mergeProcedureBodies(existing, code).code).toBe(`import {base} from '../orpc'

export const getB=base.route({method:'GET',path:'/b'}).handler(async({input})=>{return 'b'})
`)
  })

  it('carries the body, the middleware and the calls after the handler of a stub', () => {
    const existing = `import {os} from '@orpc/server'
import {auth} from '../auth'

export const getB=os.use(auth).route({method:'GET',path:'/old'}).handler(async({input})=>{return 'b'}).callable()
`
    expect(mergeProcedureBodies(existing, CODE).code).toBe(`import {os} from '@orpc/server'
import {db} from '../db'
import {auth} from '../auth'

export const getA=os.route({method:'GET',path:'/a'}).handler(async({input})=>{return db.a()})

export const getB=os.use(auth).route({method:'GET',path:'/b'}).handler(async({input})=>{return 'b'}).callable()
`)
  })

  it('carries a handler to the procedure of its route, whatever the name it had', () => {
    const existing =
      "export const getB2=os.route({method:'GET',path:'/b'}).handler(async () => readB())\n" +
      "export const getB=os.route({method:'GET',path:'/-/b'}).handler(async () => readOther())\n"
    expect(mergeProcedureBodies(existing, CODE).code).toBe(
      CODE.replace(
        "path:'/b'}).handler(async({input})=>{})",
        "path:'/b'}).handler(async({input})=>readB())",
      ),
    )
  })

  it('keeps a procedure the code already implements', () => {
    const existing =
      "export const getA=os.route({method:'GET',path:'/a'}).handler(async({input})=>{return 'other'})\n"
    expect(mergeProcedureBodies(existing, CODE).code).toBe(CODE)
  })

  it('brings only the specifiers the code does not bind yet, and no unused import', () => {
    const existing = `import {os} from '@orpc/server'
import client,{db,cache as store} from '../db'
import type {Row,Other} from '../types'
import * as log from '../log'
import {unused} from '../unused'

export const getB=os.handler(async({input})=>{const row:Row=store.get(client);log.info(row);return db.b()})
`
    expect(mergeProcedureBodies(existing, CODE).code).toBe(`import {os} from '@orpc/server'
import {db} from '../db'
import client,{cache as store} from '../db'
import type {Row} from '../types'
import * as log from '../log'

export const getA=os.route({method:'GET',path:'/a'}).handler(async({input})=>{return db.a()})

export const getB=os.route({method:'GET',path:'/b'}).handler(async({input})=>{const row:Row=store.get(client);log.info(row);return db.b()})
`)
  })

  it('puts the imports first in a code that has none', () => {
    expect(
      mergeProcedureBodies(
        "import {db} from '../db'\nexport const getB=os.handler(async()=>{return db.b()})\n",
        'export const getB=os.handler(async()=>{})\n',
      ).code,
    ).toBe("import {db} from '../db'\n\nexport const getB=os.handler(async()=>{return db.b()})\n")
  })

  it('brings an import of a module the generator owns too, joined to the one the code has', () => {
    const existing = `import {os,ORPCError} from '@orpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'

export const getB=os.handler(async({input})=>{if(!input)throw new ORPCError('BAD_REQUEST');return z.parse(PostSchema,input)})
`
    expect(mergeProcedureBodies(existing, CODE, new Set(['../components'])).code).toBe(
      CODE.replace("import {os} from '@orpc/server'", "import {os,ORPCError} from '@orpc/server'")
        .replace(
          "import {db} from '../db'\n",
          "import {db} from '../db'\nimport * as z from 'zod'\nimport {PostSchema} from '../components'\n",
        )
        .replace(
          "path:'/b'}).handler(async({input})=>{})",
          "path:'/b'}).handler(async({input})=>{if(!input)throw new ORPCError('BAD_REQUEST');return z.parse(PostSchema,input)})",
        ),
    )
  })

  it('imports a name the code binds otherwise under a name of its own, and reads that', () => {
    const code = `import {os} from '@orpc/server'
import {read} from '../list'

export const getA=os.route({method:'GET',path:'/a'}).handler(async()=>{return read()})

export const getB=os.route({method:'GET',path:'/b'}).handler(async()=>{})

export const getC=os.route({method:'GET',path:'/c'}).handler(async()=>{})
`
    // `x.read` and the key `read:` name no binding; `{ read }` reads one.
    const existing = `import {os} from '@orpc/server'
import {read} from '../summary'
import {format} from '../format'

export const getB=os.route({method:'GET',path:'/b'}).handler(async()=>{const entry={read,name:x.read};return read(entry)})
export const getC=os.route({method:'GET',path:'/c'}).handler(async()=>{return {read:x.format(1)}})
`
    expect(mergeProcedureBodies(existing, code)).toStrictEqual({
      code: `import {os} from '@orpc/server'
import {read} from '../list'
import {read as read2} from '../summary'

export const getA=os.route({method:'GET',path:'/a'}).handler(async()=>{return read()})

export const getB=os.route({method:'GET',path:'/b'}).handler(async()=>{const entry={read: read2,name:x.read};return read2(entry)})

export const getC=os.route({method:'GET',path:'/c'}).handler(async()=>{return {read:x.format(1)}})
`,
      conflicts: [],
      carried: ['getB', 'getC'],
    })
  })

  it('imports a name under one name of its own for every procedure that reads it', () => {
    const code = `import {os} from '@orpc/server'
import {read} from '../list'

export const getB=os.route({method:'GET',path:'/b'}).handler(async()=>{})
export const getC=os.route({method:'GET',path:'/c'}).handler(async()=>{})
`
    const existing = `import {os} from '@orpc/server'
import read from '../summary'

export const listB=os.route({method:'GET',path:'/b'}).handler(async()=>{return read()})
export const listC=os.route({method:'GET',path:'/c'}).handler(async()=>{return read(1)})
`
    expect(mergeProcedureBodies(existing, code)).toStrictEqual({
      code: `import {os} from '@orpc/server'
import {read} from '../list'
import read2 from '../summary'

export const getB=os.route({method:'GET',path:'/b'}).handler(async()=>{return read2()})
export const getC=os.route({method:'GET',path:'/c'}).handler(async()=>{return read2(1)})
`,
      conflicts: [],
      carried: ['listB', 'listC'],
    })
  })

  it('carries no procedure whose name it cannot keep, and names it', () => {
    const code = `import {os} from '@orpc/server'
import {read} from '../list'

const format = String

export const getB=os.route({method:'GET',path:'/b'}).handler(async()=>{})
export const getC=os.route({method:'GET',path:'/c'}).handler(async()=>{})
`
    // `getB` declares `read` itself; `getC` reads a helper of its file, which the code has
    // another of.
    const existing = `import {os} from '@orpc/server'
import {read} from '../summary'

const format = (value) => JSON.stringify(value)

export const getB=os.route({method:'GET',path:'/b'}).handler(async()=>{const list=[1].map((read)=>read);return read(list)})
export const getC=os.route({method:'GET',path:'/c'}).handler(async()=>{return format(1)})
`
    expect(mergeProcedureBodies(existing, code)).toStrictEqual({
      code,
      conflicts: ['getB reads read', 'getC reads format'],
      carried: [],
    })
  })

  it('answers the code as it is when either file does not parse, or nothing moves', () => {
    expect(mergeProcedureBodies('export const = ;', CODE).code).toBe(CODE)
    expect(mergeProcedureBodies(CODE, 'export const = ;').code).toBe('export const = ;')
    expect(
      mergeProcedureBodies('export const getC=os.handler(async()=>{return 1})\n', CODE).code,
    ).toBe(CODE)
  })
})

describe('mergeProcedureBodies with the errors of the document', () => {
  const CODE = `export const getB=os.route({method:'GET',path:'/b'}).errors({NOT_FOUND:{}}).handler(async({input})=>{})
`
  const ERRORS = generatedErrorCodes([CODE])

  it("carries a handler into a stub, the errors the generator writes being no one's code", () => {
    const existing = `export const getB=os.route({method:'GET',path:'/b'}).errors({NOT_FOUND:{},TEAPOT:{}}).handler(async({input})=>{return 1})
`
    const { code, carried } = mergeProcedureBodies(existing, CODE, new Set(), [], ERRORS)
    expect(code).toBe(
      `export const getB=os.route({method:'GET',path:'/b'}).errors({NOT_FOUND:{}}).errors({TEAPOT:{}}).handler(async({input})=>{return 1})
`,
    )
    expect(carried).toStrictEqual(['getB'])
    expect(isCarriedWhole(existing, [code], new Set(carried), [], ERRORS)).toBe(true)
  })

  it("reads a stub that holds only the errors the generator writes as no one's code", () => {
    expect(ERRORS).toStrictEqual(new Map([['getB', new Set(['NOT_FOUND'])]]))
    const target = CODE.replace('.errors({NOT_FOUND:{}})', '')
    // Without the codes, the `.errors()` is a call of the user's, which `target` does not hold.
    expect(isCarriedWhole(CODE, [target])).toBe(false)
    expect(isCarriedWhole(CODE, [target], new Set(), [], ERRORS)).toBe(true)
  })
})

describe('mergeProcedureBodies with retired statements', () => {
  it('carries a handler that read the os of a statement retired into a file that imports os', () => {
    const existing =
      "import { implement } from '@orpc/server'\nimport { contract } from '../contract'\n\nconst os = implement(contract)\n\nexport const getA = os.getA.handler(async () => 'a')\n"
    const code = "import {os} from '..'\n\nexport const getA=os.getA.handler(async()=>{})\n"
    expect(
      mergeProcedureBodies(existing, code, new Set(['..']), ['const os=implement(contract)']),
    ).toStrictEqual({
      code: "import {os} from '..'\n\nexport const getA=os.getA.handler(async()=>'a')\n",
      conflicts: [],
      carried: ['getA'],
    })
  })

  it('does not carry it without them: the os it read is not the one the file imports', () => {
    const existing =
      "import { implement } from '@orpc/server'\nimport { contract } from '../contract'\n\nconst os = implement(contract)\n\nexport const getA = os.getA.handler(async () => 'a')\n"
    const code = "import {os} from '..'\n\nexport const getA=os.getA.handler(async()=>{})\n"
    expect(mergeProcedureBodies(existing, code, new Set(['..'])).conflicts).toStrictEqual([
      'getA reads os',
    ])
  })
})

describe('isCarriedWhole', () => {
  const CODES = [
    "import {implement} from '@orpc/server'\nconst os=implement(contract)\nexport const getA=os.getA.use(auth).handler(async({input})=>{return 'a'}).callable()\n",
    'export const getB=os.getB.handler(async({input})=>{})\n',
  ]

  it('is true when every implementation is in one of the codes', () => {
    expect(
      isCarriedWhole(
        "import { auth } from '../auth'\n\nconst os = implement(contract);\n\nexport const getA = os.getA.use(auth).handler(async({input})=>{return 'a'}).callable()\n",
        CODES,
      ),
    ).toBe(true)
  })

  it('takes a statement retired for what the generator writes', () => {
    const existing =
      "import { implement } from '@orpc/server'\n\nconst os = implement(contract)\n\nexport const getB = os.getB.handler(async () => {})\n"
    const codes = ["import {os} from '..'\nexport const getB=os.getB.handler(async({input})=>{})\n"]
    expect(isCarriedWhole(existing, codes)).toBe(false)
    expect(isCarriedWhole(existing, codes, new Set(), ['const os=implement(contract)'])).toBe(true)
  })

  it('finds an implementation by its route when the name moved', () => {
    const codes = ["export const getB=os.route({method:'GET',path:'/b'}).handler(readB)\n"]
    expect(
      isCarriedWhole(
        "export const getB2=os.route({method:'GET',path:'/b'}).handler(readB)\n",
        codes,
      ),
    ).toBe(true)
    expect(
      isCarriedWhole(
        "export const getB=os.route({method:'GET',path:'/-/b'}).handler(readA)\n",
        codes,
      ),
    ).toBe(false)
  })

  it('is true for stubs, of a procedure the document no longer has too', () => {
    expect(
      isCarriedWhole(
        'export const getB=os.getB.handler(async({input})=>{})\nexport const getGone=os.handler(async()=>{})\n',
        CODES,
      ),
    ).toBe(true)
  })

  it.each([
    ['a file that does not parse', 'export const = ;'],
    ['another implementation', "export const getA=os.getA.handler(async({input})=>{return 'z'})\n"],
    [
      'other middleware',
      "export const getA=os.getA.use(other).handler(async({input})=>{return 'a'}).callable()\n",
    ],
    [
      'an implementation of a procedure that is gone',
      'export const getGone=os.handler(async()=>{return 1})\n',
    ],
    ['a helper', 'const TTL=60\nexport const getB=os.getB.handler(async({input})=>{})\n'],
    ['an exported const that is no procedure', "export const helper='kept'\n"],
  ])('is false for %s', (_, existing) => {
    expect(isCarriedWhole(existing, CODES)).toBe(false)
  })
})

import { describe, expect, it } from 'vite-plus/test'

import {
  isCarriedWhole,
  mergeProcedureBodies,
  mergeProcedureFile,
  procedureNames,
} from './index.js'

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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
    expect(result).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).use(logMiddleware, input=>input).output(z.object({items:z.array(z.string())})).handler(async({input})=>{return {items:[]}})\n",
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const result = mergeProcedureFile(existing, generated)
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
    const first = mergeProcedureFile(userEdited, generated)
    const second = mergeProcedureFile(first, generated)
    expect(second).toBe(first)
  })

  it('should be idempotent for stub-only procedures', () => {
    const generated = `import {os} from '@orpc/server'
import * as z from 'zod/v4'

export const listPosts=os.route({method:'GET',path:'/posts'}).input(z.object({})).handler(async({input})=>{})
`
    const first = mergeProcedureFile(generated, generated)
    const second = mergeProcedureFile(first, generated)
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
    const first = mergeProcedureFile(userEdited, generatedV2)
    expect(first).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        "import {db} from '../db.js'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional(),cursor:z.string().optional()})).use(logMiddleware, input=>input).output(z.object({items:z.array(z.string()),next:z.string().optional()})).handler(async({input})=>{return db.find()}).callable()\n",
    )
    const second = mergeProcedureFile(first, generatedV2)
    expect(second).toBe(first)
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
    const first = mergeProcedureFile(userEdited, generatedV2)
    expect(first).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return db.find()})\n" +
        '\n' +
        "export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string()})).handler(async({input})=>{})\n",
    )
    const second = mergeProcedureFile(first, generatedV2)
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
    const first = mergeProcedureFile(userEdited, generated)
    expect(first).toBe(
      "import {os} from '@orpc/server'\n" +
        "import * as z from 'zod/v4'\n" +
        '\n' +
        "export const listPosts=os.use(auth).route({method:'GET',path:'/posts'}).input(z.object({limit:z.number().optional()})).handler(async({input})=>{return db.find()}).callable()\n" +
        '\n' +
        "export const createPost=os.route({method:'POST',path:'/posts'}).input(z.object({title:z.string(),body:z.string()})).handler(async({input})=>{})\n",
    )
    const second = mergeProcedureFile(first, generated)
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
    expect(mergeProcedureFile(existing, generated, new Set(['@/schemas']))).toBe(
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
    expect(mergeProcedureFile(existing, generated, new Set(['../contract']))).toBe(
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

  it('returns the generated file as is when the existing one has no procedures', () => {
    const generated = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{})
`
    expect(mergeProcedureFile('// emptied by hand\n', generated)).toBe(generated)
  })

  it('leaves an existing file that does not parse as it is', () => {
    const existing = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{return db.posts.findMany(
`
    const generated = `import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{})
`
    expect(mergeProcedureFile(existing, generated)).toBe(existing)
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
    expect(mergeProcedureFile(existing, generated)).toBe(`import {os} from '@orpc/server'

export const listPosts=os.route({method:'GET',path:'/posts'}).handler(async({input})=>{
  // the newest first
  return db.posts.findMany({ orderBy: { id: 'desc' } })
})
`)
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

  it('carries the body, the middleware and the calls after the handler of a stub', () => {
    const existing = `import {os} from '@orpc/server'
import {auth} from '../auth'

export const getB=os.use(auth).route({method:'GET',path:'/old'}).handler(async({input})=>{return 'b'}).callable()
`
    expect(mergeProcedureBodies(existing, CODE)).toBe(`import {os} from '@orpc/server'
import {db} from '../db'
import {auth} from '../auth'

export const getA=os.route({method:'GET',path:'/a'}).handler(async({input})=>{return db.a()})

export const getB=os.use(auth).route({method:'GET',path:'/b'}).handler(async({input})=>{return 'b'}).callable()
`)
  })

  it('keeps a procedure the code already implements', () => {
    const existing =
      "export const getA=os.route({method:'GET',path:'/a'}).handler(async({input})=>{return 'other'})\n"
    expect(mergeProcedureBodies(existing, CODE)).toBe(CODE)
  })

  it('brings only the specifiers the code does not bind yet, and no unused import', () => {
    const existing = `import {os} from '@orpc/server'
import client,{db,cache as store} from '../db'
import type {Row,Other} from '../types'
import * as log from '../log'
import {unused} from '../unused'

export const getB=os.handler(async({input})=>{const row:Row=store.get(client);log.info(row);return db.b()})
`
    expect(mergeProcedureBodies(existing, CODE)).toBe(`import {os} from '@orpc/server'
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
      ),
    ).toBe("import {db} from '../db'\n\nexport const getB=os.handler(async()=>{return db.b()})\n")
  })

  it('brings no import of a module the generator owns', () => {
    const existing = `import {os} from '@orpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'

export const getB=os.handler(async({input})=>{return z.parse(PostSchema,input)})
`
    expect(mergeProcedureBodies(existing, CODE, new Set(['../components']))).toBe(
      CODE.replace(
        "path:'/b'}).handler(async({input})=>{})",
        "path:'/b'}).handler(async({input})=>{return z.parse(PostSchema,input)})",
      ),
    )
  })

  it('answers the code as it is when either file does not parse, or nothing moves', () => {
    expect(mergeProcedureBodies('export const = ;', CODE)).toBe(CODE)
    expect(mergeProcedureBodies(CODE, 'export const = ;')).toBe('export const = ;')
    expect(mergeProcedureBodies('export const getC=os.handler(async()=>{return 1})\n', CODE)).toBe(
      CODE,
    )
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

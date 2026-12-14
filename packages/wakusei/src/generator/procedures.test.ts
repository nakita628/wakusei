import { describe, expect, it } from 'vite-plus/test'

import { makeOperations } from '../helper/operations.js'
import { makeContract, makeContractImplementations, makeServerProcedures } from './procedures.js'

const schemas = {
  Tag: { type: 'string' },
  Pet: { type: 'object', properties: { name: { type: 'string' } } },
}

const openapi = {
  openapi: '3.1.0',
  info: { title: 't', version: '1' },
  paths: {
    '/': { get: { responses: { '200': { description: 'It\'s "ok"\nreally' } } } },
    '/users/{id}': {
      parameters: [{ $ref: '#/components/parameters/Id' }],
      patch: {
        tags: ['users'],
        summary: 'Patch',
        deprecated: true,
        parameters: [
          { name: 'dry-run', in: 'query', required: true, schema: { type: 'boolean' } },
          { name: 'X-Trace', in: 'header', schema: { type: 'string' } },
          {
            name: 'filter',
            in: 'query',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { q: { type: 'string' } } },
              },
            },
          },
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['id'],
                properties: { id: { type: 'string' }, name: { $ref: '#/components/schemas/Tag' } },
              },
            },
          },
        },
        responses: { '202': { $ref: '#/components/responses/Accepted' } },
      },
    },
    '/items': { $ref: '#/components/pathItems/Items' },
  },
  webhooks: {
    newPet: {
      post: {
        requestBody: { $ref: '#/components/requestBodies/PetBody' },
        responses: { '200': { description: 'OK' } },
      },
    },
  },
  components: {
    schemas,
    parameters: { Id: { name: 'id', in: 'path', required: true, schema: { type: 'integer' } } },
    responses: {
      Accepted: {
        description: 'Accepted for processing',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
      },
    },
    requestBodies: {
      PetBody: {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
      },
    },
    pathItems: { Items: { post: { responses: {} }, delete: { responses: {} } } },
  },
}

const operations = makeOperations(openapi as never)
const context = {
  lib: 'zod',
  schemas: schemas as never,
  identifiers: new Map([
    ['Tag', 'Tag'],
    ['Pet', 'Pet'],
  ]),
  prefix: undefined,
} as const

describe('makeOperations', () => {
  it('resolves references, picks the success response and serves webhooks as /<name>', () => {
    expect(
      operations.map((op) => [
        op.name,
        op.path,
        op.successStatus,
        op.successDescription,
        op.output,
        op.parameters.map((p) => `${p.in}:${p.name}`),
      ]),
    ).toStrictEqual([
      ['get', '/', 200, 'It\'s "ok"\nreally', undefined, []],
      [
        'patchUsersId',
        '/users/{id}',
        202,
        'Accepted for processing',
        { $ref: '#/components/schemas/Pet' },
        ['path:id', 'query:dry-run', 'header:X-Trace', 'query:filter'],
      ],
      ['postItems', '/items', 201, undefined, undefined, []],
      ['deleteItems', '/items', 204, undefined, undefined, []],
      ['postNewPet', '/newPet', 200, undefined, undefined, []],
    ])
  })
})

const info = { title: 't', version: '1' }

function summarize(document: unknown) {
  return makeOperations(document as never).map((op) => [
    op.name,
    op.path,
    op.successStatus,
    op.output,
  ])
}

describe('makeOperations on a sparse document', () => {
  it('reads the webhooks of a document that has no paths', () => {
    expect(
      summarize({
        openapi: '3.1.0',
        info,
        webhooks: { ping: { post: { responses: { '200': { description: 'ok' } } } } },
      }),
    ).toStrictEqual([['postPing', '/ping', 200, undefined]])
  })

  it("gives an operation with no responses its method's conventional status", () => {
    expect(
      summarize({ openapi: '3.1.0', info, paths: { '/': { get: {} }, '/items': { post: {} } } }),
    ).toStrictEqual([
      ['get', '/', 200, undefined],
      ['postItems', '/items', 201, undefined],
    ])
  })

  it('skips a specification extension under paths, whatever its value', () => {
    expect(
      summarize({
        openapi: '3.0.0',
        info,
        paths: {
          'x-an-extension-null': null,
          'x-codegen-contextRoot': '/apis/registry/v2',
          'x-an-extension-object': { get: { responses: {} } },
          '/thing': { get: { responses: { default: { description: 'ok' } } } },
        },
      }),
    ).toStrictEqual([['getThing', '/thing', 200, undefined]])
  })
})

/** Each path's procedure name. */
function names(paths: { readonly [path: string]: unknown }) {
  return Object.fromEntries(
    summarize({ openapi: '3.0.0', info, paths }).map(([name, path]) => [path, name]),
  )
}

describe('makeOperations on paths that spell the same name', () => {
  const get = { get: { responses: {} } }

  it('numbers the operations after the shortest path by length, whatever the document order', () => {
    const expected = {
      '/groups/{id}/epics': 'getGroupsIdEpics',
      '/groups/{id}/epics/': 'getGroupsIdEpics2',
      '/groups/{id}/-/epics': 'getGroupsIdEpics3',
    }
    expect(
      names({ '/groups/{id}/-/epics': get, '/groups/{id}/epics/': get, '/groups/{id}/epics': get }),
    ).toStrictEqual(expected)
    expect(
      names({ '/groups/{id}/epics': get, '/groups/{id}/epics/': get, '/groups/{id}/-/epics': get }),
    ).toStrictEqual(expected)
  })

  it('orders paths of one length by how they sort', () => {
    expect(names({ '/service_types': get, '/service-types': get })).toStrictEqual({
      '/service-types': 'getServiceTypes',
      '/service_types': 'getServiceTypes2',
    })
  })

  it('skips a number another operation already spells', () => {
    expect(names({ '/files': get, '/files/*': get, '/files2': get })).toStrictEqual({
      '/files': 'getFiles',
      '/files/*': 'getFiles3',
      '/files2': 'getFiles2',
    })
  })

  it('leaves the same path under another method alone', () => {
    expect(
      summarize({
        openapi: '3.0.0',
        info,
        paths: { '/files': { get: { responses: {} }, post: { responses: {} } } },
      }).map(([name]) => name),
    ).toStrictEqual(['getFiles', 'postFiles'])
  })
})

describe('makeServerProcedures', () => {
  it('chains route, input, output and a stub handler per operation', () => {
    expect(makeServerProcedures(operations, context).split('\n\n')).toStrictEqual([
      'export const get=os.route({method:"GET",path:"/",successDescription:"It\'s \\"ok\\"\\nreally"}).handler(async({input})=>{})',
      'export const patchUsersId=os.route({method:"PATCH",path:"/users/{id}",tags:["users"],summary:"Patch",deprecated:true,successStatus:202,successDescription:"Accepted for processing"}).input(z.object({id:z.preprocess((val)=>typeof val===\'string\'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int()),"dry-run":z.stringbool(),filter:z.object({q:z.string().exactOptional()}).exactOptional(),name:TagSchema.exactOptional()})).output(PetSchema).handler(async({input})=>{})',
      'export const postItems=os.route({method:"POST",path:"/items",successStatus:201}).handler(async({input})=>{})',
      'export const deleteItems=os.route({method:"DELETE",path:"/items",successStatus:204}).handler(async({input})=>{})',
      'export const postNewPet=os.route({method:"POST",path:"/newPet"}).input(PetSchema).handler(async({input})=>{})',
    ])
  })

  it("splits a parameter's text by its style, explode and allowEmptyValue", () => {
    const styled = makeOperations({
      openapi: '3.1.0',
      info: { title: 't', version: '1' },
      paths: {
        '/items': {
          get: {
            parameters: [
              {
                name: 'ids',
                in: 'query',
                style: 'form',
                explode: false,
                schema: { type: 'array', items: { type: 'integer' } },
              },
              { name: 'q', in: 'query', allowEmptyValue: true, schema: { type: 'string' } },
              { name: 'tag', in: 'query', style: 'unknown', schema: { type: 'string' } },
            ],
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    } as never)
    expect(makeServerProcedures(styled, context)).toBe(
      "export const getItems=os.route({method:\"GET\",path:\"/items\"}).input(z.object({ids:z.preprocess((val)=>{if(typeof val!=='string')return val;const text=val;return (text===''?[]:text.split(\",\"))},z.preprocess((val)=>(val===undefined||globalThis.Array.isArray(val)?val:[val]),z.array(z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int())))).exactOptional(),q:z.preprocess((val)=>(val===''?undefined:val),z.string()).exactOptional(),tag:z.string().exactOptional()})).handler(async({input})=>{})",
    )
  })
})

describe('makeContract', () => {
  it('builds one router, prefixing every path', () => {
    expect(
      makeContract(operations.slice(1, 2), { ...context, lib: 'valibot', prefix: '/v1' }),
    ).toBe(
      'export const contract={patchUsersId:oc.route({method:"PATCH",path:"/v1/users/{id}",tags:["users"],summary:"Patch",deprecated:true,successStatus:202,successDescription:"Accepted for processing"}).input(v.object({id:v.pipe(v.string(),v.regex(/^-?(?:0|[1-9]\\d*)$/),v.metadata({type:\'integer\'}),v.transform((input)=>globalThis.Number(input)),v.number(),v.safeInteger()),"dry-run":v.pipe(v.string(),v.metadata({type:"boolean"}),v.pipe(v.string(),v.regex(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i),v.transform((input)=>/^(?:true|1|yes|on|y|enabled)$/i.test(input)))),filter:v.optional(v.object({q:v.exactOptional(v.string())})),name:v.optional(TagSchema)})).output(PetSchema)}',
    )
  })

  it('marks optional fields in the key for arktype', () => {
    expect(makeContract(operations.slice(1, 2), { ...context, lib: 'arktype' })).toBe(
      'export const contract={patchUsersId:oc.route({method:"PATCH",path:"/users/{id}",tags:["users"],summary:"Patch",deprecated:true,successStatus:202,successDescription:"Accepted for processing"}).input(type({id:type("string").pipe((data, ctx) => { const value = /^-?(?:0|[1-9]\\d*)$/.test(data) ? globalThis.Number(data) : globalThis.Number.NaN; return globalThis.Number.isSafeInteger(value) ? value : ctx.error("an integer") }),"dry-run":type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe((data) => /^(?:true|1|yes|on|y|enabled)$/i.test(data)),"filter?":type({"q?":"string"}),"name?":TagSchema})).output(PetSchema)}',
    )
  })

  it('is empty without operations', () => {
    expect(makeContract([], context)).toBe('')
  })

  it('ends the router with `as const` when readonly is on, and not otherwise', () => {
    const [operation] = operations
    const off = makeContract(operation ? [operation] : [], context)
    expect(off.endsWith('}')).toBe(true)
    expect(makeContract(operation ? [operation] : [], { ...context, readonly: false })).toBe(off)
    expect(makeContract(operation ? [operation] : [], { ...context, readonly: true })).toBe(
      `${off} as const`,
    )
    expect(makeContract([], { ...context, readonly: true })).toBe('')
  })
})

describe('makeContractImplementations', () => {
  it('implements the contract with one stub per procedure', () => {
    expect(makeContractImplementations(operations.slice(0, 2))).toBe(
      'const os=implement(contract)\n\nexport const get=os.get.handler(async({input})=>{})\nexport const patchUsersId=os.patchUsersId.handler(async({input})=>{})',
    )
  })
})

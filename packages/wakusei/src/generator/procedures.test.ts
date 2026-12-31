import { makeSchemaIdentifiers } from 'oas-truth'
import { describe, expect, it } from 'vite-plus/test'

import { makeSkippedErrorResponses } from '../helper/errors.js'
import {
  makeConflictingJsonBodies,
  makeOperations,
  makeSharedRoutes,
  makeUnresolvedHeaders,
  makeUnresolvedPathItems,
} from '../helper/operations.js'
import {
  makeContract,
  makeContractImplementations,
  makeImplementerModule,
  makeServerProcedures,
} from './procedures.js'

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

describe('makeSharedRoutes', () => {
  const NO_CONTENT = { responses: { '204': { description: 'No Content' } } }
  const documentOf = (webhook: unknown) =>
    ({
      openapi: '3.1.0',
      info,
      paths: { '/orders': { post: NO_CONTENT }, '/orders/{id}': { post: NO_CONTENT } },
      webhooks: { orders: webhook },
    }) as never

  it('names a webhook served at the method and path of an operation of paths, and both', () => {
    expect(makeSharedRoutes(documentOf({ get: NO_CONTENT, post: NO_CONTENT }))).toStrictEqual([
      'POST /orders: paths./orders.post and webhooks.orders.post',
    ])
  })

  it('is empty when their methods differ', () => {
    expect(makeSharedRoutes(documentOf({ get: NO_CONTENT }))).toStrictEqual([])
  })
})

/** A document of `paths`, `webhooks` and `components.pathItems`. */
function pathItemDocument(paths: unknown, pathItems: unknown = {}, webhooks: unknown = {}) {
  return { openapi: '3.1.0', info, paths, webhooks, components: { pathItems } } as never
}

describe('a Path Item with a $ref', () => {
  const NO_CONTENT = { responses: { '204': { description: 'No Content' } } }
  const Q = { name: 'q', in: 'query', required: true, schema: { type: 'string' } }
  const ID = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }

  it('keeps the methods and parameters beside its $ref, through each Path Item it points to', () => {
    const ops = makeOperations(
      pathItemDocument(
        {
          '/pets': { $ref: '#/components/pathItems/Read', post: NO_CONTENT, parameters: [Q] },
          '/pets/{id}': { get: NO_CONTENT, parameters: [ID] },
          '/animals/{id}': { $ref: '#/paths/~1pets~1%7Bid%7D' },
        },
        {
          Read: { $ref: '#/components/pathItems/Base', put: NO_CONTENT },
          Base: { get: NO_CONTENT },
        },
      ),
    )
    expect(ops.map((op) => [op.name, op.parameters.map((p) => `${p.in}:${p.name}`)])).toStrictEqual(
      [
        ['getPets', ['query:q']],
        ['postPets', ['query:q']],
        ['putPets', ['query:q']],
        ['getPetsId', ['path:id']],
        ['getAnimalsId', ['path:id']],
      ],
    )
  })

  it('keeps the field beside its $ref when the Path Item it points to has one as well', () => {
    const ops = makeOperations(
      pathItemDocument(
        {
          '/pets': {
            $ref: '#/components/pathItems/Read',
            get: { summary: 'own', ...NO_CONTENT },
            parameters: [Q],
          },
        },
        {
          Read: {
            get: { summary: 'referred', ...NO_CONTENT },
            parameters: [{ name: 'tag', in: 'query', schema: { type: 'string' } }],
          },
        },
      ),
    )
    expect(
      ops.map((op) => [op.name, op.summary, op.parameters.map((p) => `${p.in}:${p.name}`)]),
    ).toStrictEqual([['getPets', 'own', ['query:q']]])
  })

  it('requires the query parameter beside its $ref, as the inline Path Item does, in both modes', () => {
    const referred = makeOperations(
      pathItemDocument(
        { '/pets': { $ref: '#/components/pathItems/Read', parameters: [Q] } },
        { Read: { get: NO_CONTENT } },
      ),
    )
    const inline = makeOperations(
      pathItemDocument({ '/pets': { get: NO_CONTENT, parameters: [Q] } }),
    )
    const chain =
      'meta(openapi({method:"GET",path:"/pets",successStatus:204})).input(z.object({q:z.string()}))'
    expect(makeServerProcedures(referred, context)).toBe(
      `export const getPets=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(referred, context)).toBe(
      `export const contract={getPets:oc.${chain}} as const`,
    )
    expect(makeServerProcedures(referred, context)).toBe(makeServerProcedures(inline, context))
  })

  it('names each Path Item whose $ref goes round in a cycle or points to no Path Item', () => {
    const document = pathItemDocument(
      {
        '/pets': { $ref: '#/components/pathItems/A' },
        '/dogs': { $ref: '#/paths/~1dogs' },
        '/title': { $ref: '#/info/title' },
        '/missing': { $ref: '#/components/pathItems/Missing' },
        '/remote': { $ref: 'pets.yaml#/components/pathItems/A' },
        '/cats': { get: NO_CONTENT },
      },
      { A: { $ref: '#/components/pathItems/B' }, B: { $ref: '#/components/pathItems/A' } },
      { hook: { $ref: '#/components/pathItems/Missing', post: NO_CONTENT } },
    )
    expect(makeUnresolvedPathItems(document)).toStrictEqual([
      'paths./pets: #/components/pathItems/A → #/components/pathItems/B → #/components/pathItems/A goes round in a cycle',
      'paths./dogs: #/paths/~1dogs → #/paths/~1dogs goes round in a cycle',
      'paths./title: #/info/title points to no Path Item',
      'paths./missing: #/components/pathItems/Missing points to no Path Item',
      'paths./remote: pets.yaml#/components/pathItems/A points to no Path Item',
      'webhooks.hook: #/components/pathItems/Missing points to no Path Item',
    ])
    expect(makeOperations(document).map((op) => op.name)).toStrictEqual(['getCats'])
  })

  it('names none when each $ref leads to a Path Item', () => {
    expect(makeUnresolvedPathItems(openapi as never)).toStrictEqual([])
  })

  it('reads a path without an object as one without operations', () => {
    const document = pathItemDocument({ '/pets': null, '/cats': { get: NO_CONTENT } })
    expect(makeOperations(document).map((op) => op.name)).toStrictEqual(['getCats'])
    expect(makeUnresolvedPathItems(document)).toStrictEqual([])
  })
})

describe('an alias of a component with a description of its own', () => {
  // A component may be a reference to another one, with a description beside it.
  const document = {
    openapi: '3.1.0',
    info: { title: 'Pets', version: '1' },
    paths: {
      '/pets': {
        post: {
          parameters: [{ $ref: '#/components/parameters/PageSize' }],
          requestBody: { $ref: '#/components/requestBodies/CreatePet' },
          responses: { '200': { $ref: '#/components/responses/Listed' } },
        },
      },
    },
    components: {
      parameters: {
        Limit: { name: 'limit', in: 'query', required: true, schema: { type: 'integer' } },
        PageSize: { $ref: '#/components/parameters/Limit', description: 'Page size' },
      },
      requestBodies: {
        NewPet: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: { name: { type: 'string' } },
              },
            },
          },
        },
        CreatePet: { $ref: '#/components/requestBodies/NewPet', description: 'For creation' },
      },
      responses: {
        Pets: {
          description: 'Pets',
          content: {
            'application/json': { schema: { type: 'array', items: { type: 'string' } } },
          },
        },
        Listed: { $ref: '#/components/responses/Pets', description: 'The pets listed' },
      },
    },
  }

  it('is the parameter, the request body and the response it names, in both modes', () => {
    const ops = makeOperations(document as never)
    const chain =
      ".input(z.object({query:z.object({limit:z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int())}),body:z.object({name:z.string()})})).output(z.array(z.string()))"
    expect(makeServerProcedures(ops, context)).toBe(
      `export const postPets=os.meta(openapi({method:"POST",path:"/pets",successDescription:"The pets listed",inputStructure:"detailed"}))${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, context)).toBe(
      `export const contract={postPets:oc.meta(openapi({method:"POST",path:"/pets",successDescription:"The pets listed",inputStructure:"detailed"}))${chain}} as const`,
    )
  })
})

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
  it('chains route, input, output and a stub handler per operation, which takes `input` only when there is one', () => {
    expect(makeServerProcedures(operations, context).split('\n\n')).toStrictEqual([
      'export const get=os.meta(openapi({method:"GET",path:"/",successDescription:"It\'s \\"ok\\"\\nreally"})).handler(async()=>{})',
      'export const patchUsersId=os.meta(openapi({method:"PATCH",path:"/users/{id}",tags:["users"],summary:"Patch",deprecated:true,successStatus:202,successDescription:"Accepted for processing",inputStructure:"detailed"})).input(z.object({params:z.object({id:z.preprocess((val)=>typeof val===\'string\'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int())}),query:z.object({"dry-run":z.stringbool(),filter:z.object({q:z.string().exactOptional()}).exactOptional()}),headers:z.object({"x-trace":z.string().exactOptional()}).exactOptional(),body:z.object({id:z.string(),name:TagSchema.exactOptional()}).optional()})).output(PetSchema).handler(async({input})=>{})',
      'export const postItems=os.meta(openapi({method:"POST",path:"/items",successStatus:201})).handler(async()=>{})',
      'export const deleteItems=os.meta(openapi({method:"DELETE",path:"/items",successStatus:204})).handler(async()=>{})',
      'export const postNewPet=os.meta(openapi({method:"POST",path:"/newPet"})).input(PetSchema.optional()).handler(async({input})=>{})',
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
      "export const getItems=os.meta(openapi({method:\"GET\",path:\"/items\"})).input(z.object({ids:z.preprocess((val)=>{if(typeof val!=='string')return val;const text=val;return (text===''?[]:text.split(\",\"))},z.preprocess((val)=>(val===undefined||globalThis.Array.isArray(val)?val:[val]),z.array(z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int())))).exactOptional(),q:z.preprocess((val)=>(val===''?undefined:val),z.string()).exactOptional(),tag:z.string().exactOptional()})).handler(async({input})=>{})",
    )
  })
})

function json(schema: unknown) {
  return { 'application/json': { schema } }
}

/** The operations of a document of `paths`. */
function operationsOf(paths: unknown) {
  return makeOperations({ openapi: '3.1.0', info: { title: 'Pets', version: '1' }, paths } as never)
}

/** The operations and the context of `POST /pets/{id}` in a document of the schemas `components`. */
function makeColliding(components: { readonly [k: string]: unknown }, operation: unknown) {
  const document = {
    openapi: '3.1.0',
    info: { title: 'Pets', version: '1' },
    paths: { '/pets/{id}': { post: operation } },
    components: { schemas: components },
  }
  return {
    operations: makeOperations(document as never),
    context: {
      ...context,
      schemas: components as never,
      identifiers: makeSchemaIdentifiers(components),
    },
  }
}

/** The contract of a document of `paths` and the schemas `components`. */
function makeContractOf(components: { readonly [k: string]: unknown }, paths: unknown) {
  return makeContract(
    makeOperations({
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      paths,
      components: { schemas: components },
    } as never),
    { ...context, schemas: components as never, identifiers: makeSchemaIdentifiers(components) },
  )
}

describe('a body that has no properties, next to parameters', () => {
  const parameters = [
    { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    { name: 'tag', in: 'query', schema: { type: 'string' } },
  ]
  const make = (requestBody: unknown, lib: 'zod' | 'valibot' | 'arktype' = 'zod') => {
    const document = {
      openapi: '3.1.0',
      info: { title: 't', version: '1' },
      paths: { '/pets/{id}': { post: { parameters, requestBody, responses: {} } } },
      components: { schemas },
    }
    return { operations: makeOperations(document as never), context: { ...context, lib } }
  }
  const ROUTE =
    'os.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:201,inputStructure:"detailed"}))'

  it('keeps the request in its parts, with a required body', () => {
    const { operations: ops, context: ctx } = make({
      required: true,
      content: json({ type: 'array', items: { type: 'integer' } }),
    })
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=${ROUTE}.input(z.object({params:z.object({id:z.string()}),query:z.object({tag:z.string().exactOptional()}).exactOptional(),body:z.array(z.int())})).handler(async({input})=>{})`,
    )
    expect(makeContract(ops, ctx)).toBe(
      'export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:201,inputStructure:"detailed"})).input(z.object({params:z.object({id:z.string()}),query:z.object({tag:z.string().exactOptional()}).exactOptional(),body:z.array(z.int())}))} as const',
    )
  })

  it.each([
    ['a string', { type: 'string' }, 'z.string()'],
    [
      'a oneOf',
      { oneOf: [{ type: 'string' }, { type: 'integer' }] },
      'z.xor([z.string(),z.int()])',
    ],
    [
      'a reference to a schema without properties',
      { $ref: '#/components/schemas/Tag' },
      'TagSchema',
    ],
  ])('keeps a body that is %s, optional when the request body is', (_, schema, expression) => {
    const { operations: ops, context: ctx } = make({ content: json(schema) })
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=${ROUTE}.input(z.object({params:z.object({id:z.string()}),query:z.object({tag:z.string().exactOptional()}).exactOptional(),body:${expression}.optional()})).handler(async({input})=>{})`,
    )
  })

  it('marks an optional part as each library does', () => {
    const requestBody = { content: json({ type: 'string' }) }
    const valibot = make(requestBody, 'valibot')
    expect(makeServerProcedures(valibot.operations, valibot.context)).toBe(
      `export const postPetsId=${ROUTE}.input(v.object({params:v.object({id:v.string()}),query:v.optional(v.object({tag:v.optional(v.string())})),body:v.optional(v.string())})).handler(async({input})=>{})`,
    )
    const arktype = make(requestBody, 'arktype')
    expect(makeServerProcedures(arktype.operations, arktype.context)).toBe(
      `export const postPetsId=${ROUTE}.input(type({params:type({id:type("string")}),"query?":type({"tag?":type("string")}),"body?":type("string").or("undefined")})).handler(async({input})=>{})`,
    )
  })

  it('still joins the properties of an object body with path parameters', () => {
    const { operations: ops, context: ctx } = makeColliding(
      { Pet: schemas.Pet },
      {
        parameters: [parameters[0]],
        requestBody: { content: json({ $ref: '#/components/schemas/Pet' }) },
        responses: {},
      },
    )
    expect(makeServerProcedures(ops, ctx)).toBe(
      'export const postPetsId=os.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:201})).input(z.object({id:z.string(),name:z.string().exactOptional()})).handler(async({input})=>{})',
    )
  })
})

describe('an optional request body', () => {
  const TITLE = { type: 'object', required: ['title'], properties: { title: { type: 'string' } } }
  const make = (path: string, required: boolean, lib: 'zod' | 'valibot' | 'arktype' = 'zod') => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Items', version: '1' },
      paths: {
        [path]: {
          post: {
            ...(path.includes('{id}') && {
              parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            }),
            requestBody: { required, content: json(TITLE) },
            responses: { '204': {} },
          },
        },
      },
    }
    return { operations: makeOperations(document as never), context: { ...context, lib } }
  }

  it.each([
    ['zod', 'z.object({title:z.string()}).optional()'],
    ['valibot', 'v.optional(v.object({title:v.string()}))'],
    ['arktype', 'type({title:"string"}).or("undefined")'],
  ] as const)('may be absent when it is the whole input, with %s', (lib, input) => {
    const { operations: ops, context: ctx } = make('/items', false, lib)
    const route = 'meta(openapi({method:"POST",path:"/items",successStatus:204}))'
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postItems:oc.${route}.input(${input})} as const`,
    )
  })

  it('stays required as the whole input when the request body is', () => {
    const { operations: ops, context: ctx } = make('/items', true)
    expect(makeServerProcedures(ops, ctx)).toBe(
      'export const postItems=os.meta(openapi({method:"POST",path:"/items",successStatus:204})).input(z.object({title:z.string()})).handler(async({input})=>{})',
    )
  })

  it('keeps the request in its parts rather than requiring its keys beside a path parameter', () => {
    const { operations: ops, context: ctx } = make('/items/{id}', false)
    expect(makeServerProcedures(ops, ctx)).toBe(
      'export const postItemsId=os.meta(openapi({method:"POST",path:"/items/{id}",successStatus:204,inputStructure:"detailed"})).input(z.object({params:z.object({id:z.string()}),body:z.object({title:z.string()}).optional()})).handler(async({input})=>{})',
    )
  })

  it('joins its keys with a path parameter when the request body is required', () => {
    const { operations: ops, context: ctx } = make('/items/{id}', true)
    expect(makeServerProcedures(ops, ctx)).toBe(
      'export const postItemsId=os.meta(openapi({method:"POST",path:"/items/{id}",successStatus:204})).input(z.object({id:z.string(),title:z.string()})).handler(async({input})=>{})',
    )
  })
})

describe('makeConflictingJsonBodies', () => {
  const COMPONENTS = {
    Count: { type: 'integer', description: 'A count' },
    Total: { type: 'integer' },
    Node: { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' } } },
  }
  const conflicts = (small: unknown, large: unknown) =>
    makeConflictingJsonBodies({
      openapi: '3.1.0',
      info: { title: 'Items', version: '1' },
      paths: {
        '/items': {
          post: {
            requestBody: {
              content: {
                'application/json; profile=small': { schema: small },
                'application/json; profile=large': { schema: large },
              },
            },
            responses: {},
          },
        },
      },
      components: { schemas: COMPONENTS },
    } as never)
  const CONFLICT = [
    'paths./items.post.requestBody: application/json; profile=small, application/json; profile=large',
  ]

  it.each([
    [
      'annotations and extensions',
      { type: 'integer', title: 'A', 'x-a': 1 },
      { type: 'integer', description: 'B', example: 2, examples: [3] },
    ],
    [
      'annotations of a property',
      { type: 'object', properties: { n: { type: 'integer', description: 'A' } } },
      { type: 'object', properties: { n: { type: 'integer' } } },
    ],
    [
      'a $ref beside the same schema inline',
      { $ref: '#/components/schemas/Count' },
      { type: 'integer' },
    ],
    [
      '$refs to two components of the same schema',
      { $ref: '#/components/schemas/Count' },
      { $ref: '#/components/schemas/Total' },
    ],
    [
      'annotations beside a $ref to a cycle',
      { $ref: '#/components/schemas/Node' },
      { $ref: '#/components/schemas/Node', title: 'B' },
    ],
    [
      'a $ref with only annotations beside it',
      { $ref: '#/components/schemas/Count', description: 'B' },
      { type: 'integer' },
    ],
  ])('takes schemas that differ only in %s as one', (_, small, large) => {
    expect(conflicts(small, large)).toStrictEqual([])
  })

  it.each([
    ['in type', { type: 'integer' }, { type: 'string' }],
    [
      'in a property named like an annotation',
      { type: 'object', properties: { description: { type: 'string' } } },
      { type: 'object', properties: {} },
    ],
    [
      'in a const that has an annotation key',
      { const: { description: 'a' } },
      { const: { description: 'b' } },
    ],
    [
      'in a keyword beside a $ref',
      { $ref: '#/components/schemas/Count', minimum: 1 },
      { type: 'integer' },
    ],
  ])('names a body whose schemas differ %s', (_, small, large) => {
    expect(conflicts(small, large)).toStrictEqual(CONFLICT)
  })
})

describe('the JSON media type of a body or a response', () => {
  const NEW_PET = {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string', minLength: 1 } },
  }
  const NO_CONTENT = { '204': { description: 'No Content' } }
  const make = (requestBody: unknown, responses: unknown = NO_CONTENT) => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      paths: { '/pets': { post: { requestBody, responses } } },
    }
    return makeOperations(document as never)
  }
  const ROUTE = 'meta(openapi({method:"POST",path:"/pets",successStatus:204}))'
  const INPUT = '.input(z.object({name:z.string().min(1)}))'

  it.each([
    ['application/json; charset=utf-8'],
    ['application/json;charset=UTF-8'],
    ['Application/JSON'],
  ])('reads a body of %s as application/json, in both modes', (mediaType) => {
    const ops = make({ required: true, content: { [mediaType]: { schema: NEW_PET } } })
    expect(makeServerProcedures(ops, context)).toBe(
      `export const postPets=os.${ROUTE}${INPUT}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, context)).toBe(
      `export const contract={postPets:oc.${ROUTE}${INPUT}} as const`,
    )
  })

  it('reads a body of a referenced request body with a charset', () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      paths: {
        '/pets': {
          post: {
            requestBody: { $ref: '#/components/requestBodies/NewPet' },
            responses: { '204': { description: 'No Content' } },
          },
        },
      },
      components: {
        requestBodies: {
          NewPet: {
            required: true,
            content: { 'application/json; charset=utf-8': { schema: NEW_PET } },
          },
        },
      },
    }
    expect(makeContract(makeOperations(document as never), context)).toBe(
      `export const contract={postPets:oc.${ROUTE}${INPUT}} as const`,
    )
  })

  it('takes application/json before a media type with parameters', () => {
    const ops = make({
      required: true,
      content: {
        'application/json; charset=utf-8': { schema: { type: 'string' } },
        'application/json': { schema: NEW_PET },
      },
    })
    expect(makeContract(ops, context)).toBe(
      `export const contract={postPets:oc.${ROUTE}${INPUT}} as const`,
    )
  })

  it('reads the output of a response with a charset', () => {
    const ops = make(undefined, {
      '200': {
        description: 'OK',
        content: { 'application/json; charset=utf-8': { schema: NEW_PET } },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={postPets:oc.meta(openapi({method:"POST",path:"/pets"})).output(z.object({name:z.string().min(1)}))} as const',
    )
  })

  it.each([['text/plain'], ['application/problem+json']])(
    'reads no body of %s, which oRPC does not parse as JSON',
    (mediaType) => {
      const ops = make({ required: true, content: { [mediaType]: { schema: NEW_PET } } })
      expect(makeContract(ops, context)).toBe(
        `export const contract={postPets:oc.${ROUTE}} as const`,
      )
    },
  )
})

describe('a reference inside an inline schema, to one of two names that collide', () => {
  const USER_ID = { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } }
  const USER_NAME = { type: 'object', required: ['name'], properties: { name: { type: 'string' } } }
  const OWNER = {
    type: 'object',
    required: ['owner'],
    properties: { owner: { $ref: '#/components/schemas/User' } },
  }
  const ROUTE = 'meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204}))'
  const ID = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }

  it.each([
    ['user first', { user: USER_ID, User: USER_NAME }, 'User2Schema'],
    ['User first', { User: USER_NAME, user: USER_ID }, 'UserSchema'],
  ])('names the component it refers to, %s, in both modes', (_, components, identifier) => {
    const { operations: ops, context: ctx } = makeColliding(components, {
      parameters: [ID],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          properties: { owners: { type: 'array', items: { $ref: '#/components/schemas/User' } } },
        }),
      },
      responses: { '204': { description: 'No Content' } },
    })
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=os.${ROUTE}.input(z.object({id:z.string(),owners:z.array(${identifier}).exactOptional()})).handler(async({input})=>{})`,
    )
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.${ROUTE}.input(z.object({id:z.string(),owners:z.array(${identifier}).exactOptional()}))} as const`,
    )
  })

  it.each([
    ['user first', { user: USER_ID, User: USER_NAME }, 'User2Schema'],
    ['User first', { User: USER_NAME, user: USER_ID }, 'UserSchema'],
  ])('names it in a body alone and in the output, %s', (_, components, identifier) => {
    const { operations: ops, context: ctx } = makeColliding(components, {
      requestBody: { required: true, content: json(OWNER) },
      responses: { '200': { description: 'OK', content: json(OWNER) } },
    })
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}"})).input(z.object({owner:${identifier}})).output(z.object({owner:${identifier}}))} as const`,
    )
  })
})

describe('a parameter whose schema is a boolean', () => {
  it('takes any value for true and none for false', () => {
    const ops = operationsOf({
      '/pets': {
        get: {
          parameters: [
            { name: 'any', in: 'query', required: true, schema: true },
            { name: 'none', in: 'query', schema: false },
          ],
          responses: { '204': { description: 'No Content' } },
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getPets:oc.meta(openapi({method:"GET",path:"/pets",successStatus:204})).input(z.object({any:z.any(),none:z.never().exactOptional()}))} as const',
    )
  })
})

describe('a keyword beside an allOf, without a type of its own', () => {
  it('checks the keyword in a property of the body (#208)', () => {
    const { operations: ops, context: ctx } = makeColliding(
      { Count: { type: 'integer', minimum: 1 } },
      {
        requestBody: {
          required: true,
          content: json({
            type: 'object',
            required: ['count'],
            properties: { count: { allOf: [{ $ref: '#/components/schemas/Count' }], maximum: 5 } },
          }),
        },
        responses: { '204': { description: 'ok' } },
      },
    )
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204,successDescription:"ok"})).input(z.object({count:z.intersection(CountSchema,z.any().check((ctx)=>{const val=ctx.value;if(!((typeof val !== 'number' && typeof val !== 'bigint' || val <= 5))){ctx.issues.push({code:'too_big',origin:typeof val,maximum:5,inclusive:true,input:val,continue:true})}}) as z.ZodType<unknown>)}))} as const`,
    )
  })
})

describe('a required property marked readOnly or writeOnly', () => {
  // `id` is the server's, which a request leaves out; `secret` a response leaves out.
  const PET = {
    type: 'object',
    required: ['id', 'name', 'secret'],
    properties: {
      id: { type: 'string', readOnly: true },
      name: { type: 'string' },
      secret: { type: 'string', writeOnly: true },
    },
  }
  const REF = { $ref: '#/components/schemas/Pet' }

  it('names the form of its component a request or a response reads (#216)', () => {
    expect(
      makeContractOf(
        { Pet: PET },
        {
          '/pets': {
            post: {
              requestBody: { required: true, content: json(REF) },
              responses: {
                '200': { description: 'OK', content: json(REF) },
                '404': { description: 'Missing', content: json(REF) },
              },
            },
          },
        },
      ),
    ).toBe(
      'export const contract={postPets:oc.meta(openapi({method:"POST",path:"/pets"})).input(PetRequestSchema).output(PetResponseSchema).errors({NOT_FOUND:{message:"Missing",data:PetResponseSchema}})} as const',
    )
  })

  it('leaves the property out of what a request or a response requires, inline', () => {
    expect(
      makeContractOf(
        {},
        {
          '/pets': {
            post: {
              requestBody: { required: true, content: json(PET) },
              responses: { '200': { description: 'OK', content: json(PET) } },
            },
          },
        },
      ),
    ).toBe(
      'export const contract={postPets:oc.meta(openapi({method:"POST",path:"/pets"})).input(z.object({id:z.string().meta({readOnly:true}).exactOptional(),name:z.string(),secret:z.string().meta({writeOnly:true})})).output(z.object({id:z.string().meta({readOnly:true}),name:z.string(),secret:z.string().meta({writeOnly:true}).exactOptional()}))} as const',
    )
  })

  it('reads the payload of a webhook as it is, which the API writes', () => {
    const webhooks = makeOperations({
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      webhooks: {
        petCreated: {
          post: {
            requestBody: { required: true, content: json(REF) },
            responses: { '200': { description: 'OK', content: json(REF) } },
          },
        },
      },
      components: { schemas: { Pet: PET } },
    } as never)
    expect(
      makeContract(webhooks, {
        ...context,
        schemas: { Pet: PET } as never,
        identifiers: makeSchemaIdentifiers({ Pet: PET }),
      }),
    ).toBe(
      'export const contract={postPetCreated:oc.meta(openapi({method:"POST",path:"/petCreated"})).input(PetSchema).output(PetSchema)} as const',
    )
  })

  it('leaves a readOnly property out of the fields a body joins parameters with', () => {
    expect(
      makeContractOf(
        { Pet: PET },
        {
          '/pets/{owner}': {
            post: {
              parameters: [
                { name: 'owner', in: 'path', required: true, schema: { type: 'string' } },
              ],
              requestBody: { required: true, content: json(REF) },
              responses: { '204': { description: 'No Content' } },
            },
          },
        },
      ),
    ).toBe(
      'export const contract={postPetsOwner:oc.meta(openapi({method:"POST",path:"/pets/{owner}",successStatus:204})).input(z.object({owner:z.string(),id:z.string().meta({readOnly:true}).exactOptional(),name:z.string(),secret:z.string().meta({writeOnly:true})}))} as const',
    )
  })
})

describe('a $ref with keywords beside it', () => {
  const PET = { type: 'object', properties: { name: { type: ['string', 'null'] } } }
  const REQUIRED_NAME =
    'z.intersection(PetSchema,z.any().check((ctx)=>{const val=ctx.value;if(typeof val!==\'object\'||val===null||globalThis.Array.isArray(val))return;const result=z.looseObject({}).refine((val)=>["name"].every((key)=>globalThis.Object.hasOwn(val,key))).safeParse(val);if(!result.success){for(const issue of result.error.issues){ctx.issues.push({...issue,input:ctx.value,continue:true})}}}) as z.ZodType<unknown>)'

  it('checks a keyword beside the $ref in the body and the output, in both modes', () => {
    const schema = { $ref: '#/components/schemas/Pet', required: ['name'] }
    const { operations: ops, context: ctx } = makeColliding(
      { Pet: PET },
      {
        requestBody: { required: true, content: json(schema) },
        responses: { '200': { description: 'OK', content: json(schema) } },
      },
    )
    const chain = `meta(openapi({method:"POST",path:"/pets/{id}"})).input(${REQUIRED_NAME}).output(${REQUIRED_NAME})`
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, ctx)).toBe(`export const contract={postPetsId:oc.${chain}} as const`)
  })

  it('is its component with only annotations beside it', () => {
    const schema = {
      $ref: '#/components/schemas/Pet',
      description: 'A pet',
      default: { name: null },
      'x-internal': true,
    }
    const { operations: ops, context: ctx } = makeColliding(
      { Pet: PET },
      { requestBody: { content: json(schema) }, responses: {} },
    )
    expect(makeContract(ops, ctx)).toBe(
      'export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:201})).input(PetSchema.optional())} as const',
    )
  })

  it('requires a key the required beside it names, joined with parameters', () => {
    const { operations: ops, context: ctx } = makeColliding(
      { Pet: PET },
      {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: json({ $ref: '#/components/schemas/Pet', required: ['name'] }),
        },
        responses: { '204': { description: 'No Content' } },
      },
    )
    expect(makeContract(ops, ctx)).toBe(
      'export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204})).input(z.object({id:z.string(),name:z.string().nullable()}))} as const',
    )
  })

  it('keeps the request in its parts for properties beside the $ref, both schemas checking the body', () => {
    // The component requires `profile`; the properties beside the `$ref` require its `city`.
    const { operations: ops, context: ctx } = makeColliding(
      {
        Pet: {
          type: 'object',
          required: ['profile'],
          properties: { profile: { type: 'object', properties: { city: { type: 'string' } } } },
        },
      },
      {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: json({
            $ref: '#/components/schemas/Pet',
            properties: {
              profile: {
                type: 'object',
                required: ['city'],
                properties: { city: { type: 'string' } },
              },
            },
          }),
        },
        responses: { '204': { description: 'No Content' } },
      },
    )
    const chain =
      'meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204,inputStructure:"detailed"})).input(z.object({params:z.object({id:z.string()}),body:z.intersection(PetSchema,z.object({profile:z.object({city:z.string()}).exactOptional()}))}))'
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, ctx)).toBe(`export const contract={postPetsId:oc.${chain}} as const`)
  })

  it('keeps the request in its parts for a component with properties beside a $ref of its own, in both modes', () => {
    // `name` is a property of `Base` alone: a field per property of `Extended` would leave it out.
    const { operations: ops, context: ctx } = makeColliding(
      {
        Base: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
        Extended: {
          $ref: '#/components/schemas/Base',
          type: 'object',
          required: ['title'],
          properties: { title: { type: 'string' } },
        },
      },
      {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: json({ $ref: '#/components/schemas/Extended' }) },
        responses: { '204': { description: 'No Content' } },
      },
    )
    const chain =
      'meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204,inputStructure:"detailed"})).input(z.object({params:z.object({id:z.string()}),body:ExtendedSchema}))'
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, ctx)).toBe(`export const contract={postPetsId:oc.${chain}} as const`)
  })

  it('names a component whose name collides by its identifier', () => {
    const { operations: ops, context: ctx } = makeColliding(
      { pet: { type: 'object' }, Pet: PET },
      {
        requestBody: {
          required: true,
          content: json({ $ref: '#/components/schemas/Pet', required: ['name'] }),
        },
        responses: {},
      },
    )
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:201})).input(${REQUIRED_NAME.replace('PetSchema', 'Pet2Schema')})} as const`,
    )
  })
})

/** The operations of `GET /pets` with a parameter `count` of `schema` in `location`. */
function makePets(location: string, schema: unknown, options: object = {}) {
  return operationsOf({
    [location === 'path' ? '/pets/{count}' : '/pets']: {
      get: {
        parameters: [{ name: 'count', in: location, required: true, schema, ...options }],
        responses: { '204': { description: 'No Content' } },
      },
    },
  })
}

describe('a $ref whose value arrives as text', () => {
  const COUNT = { type: 'integer', minimum: 1 }
  const components = {
    Count: COUNT,
    Status: { type: 'string', enum: ['open', 'closed'] },
    status: { type: 'string' },
    Ranked: {
      type: 'object',
      required: ['rank'],
      properties: { rank: { $ref: '#/components/schemas/Count' } },
    },
  }
  const READ_COUNT =
    "z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int().min(1))"
  const REF = { $ref: '#/components/schemas/Count' }
  const makeContext = (lib: 'zod' | 'valibot' | 'arktype' = 'zod') => ({
    ...context,
    lib,
    schemas: components as never,
    identifiers: makeSchemaIdentifiers(components),
  })
  /** The input of the contract of `GET /pets` with `schema` for its query parameter `count`. */
  const makeQuery = (schema: unknown) =>
    makeContract(makePets('query', schema), makeContext())
      .replace(/^.*\.input\(z\.object\(\{count:/u, '')
      .replace(/\}\)\)\} as const$/u, '')

  it.each([
    [
      'query',
      'getPets',
      `meta(openapi({method:"GET",path:"/pets",successStatus:204})).input(z.object({count:${READ_COUNT}}))`,
    ],
    [
      'path',
      'getPetsCount',
      `meta(openapi({method:"GET",path:"/pets/{count}",successStatus:204})).input(z.object({count:${READ_COUNT}}))`,
    ],
    [
      'header',
      'getPets',
      `meta(openapi({method:"GET",path:"/pets",successStatus:204,inputStructure:"detailed"})).input(z.object({headers:z.object({count:${READ_COUNT}})}))`,
    ],
  ])('reads a %s parameter as the schema it points to, in both modes', (location, name, chain) => {
    const ops = makePets(location, REF)
    expect(makeServerProcedures(ops, makeContext())).toBe(
      `export const ${name}=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, makeContext())).toBe(
      `export const contract={${name}:oc.${chain}} as const`,
    )
  })

  it.each([
    ['zod', 'query'],
    ['zod', 'path'],
    ['zod', 'header'],
    ['valibot', 'query'],
    ['valibot', 'path'],
    ['valibot', 'header'],
    ['arktype', 'query'],
    ['arktype', 'path'],
    ['arktype', 'header'],
  ] as const)(
    'reads as the schema written in its place does, in %s from the %s',
    (lib, location) => {
      const list = { type: 'array', items: REF, maxItems: 3 }
      const style = { style: location === 'query' ? 'form' : 'simple', explode: false }
      expect(makeContract(makePets(location, REF), makeContext(lib))).toBe(
        makeContract(makePets(location, COUNT), makeContext(lib)),
      )
      expect(makeContract(makePets(location, list, style), makeContext(lib))).toBe(
        makeContract(makePets(location, { ...list, items: COUNT }, style), makeContext(lib)),
      )
    },
  )

  it('checks a keyword beside it, and keeps its default and description', () => {
    expect(makeQuery({ ...REF, maximum: 5, default: 2, description: 'How many' })).toBe(
      `${READ_COUNT.replace('.min(1)', '.min(1).max(5)')}.default(2).meta({description:"How many"})`,
    )
  })

  it('stays the declared schema when that reads the text, with what is beside it', () => {
    const status = { $ref: '#/components/schemas/Status' }
    expect(makeQuery(status)).toBe('StatusSchema')
    expect(makeQuery({ ...status, default: 'open', description: 'Which' })).toBe(
      'StatusSchema.default("open").meta({description:"Which"})',
    )
    expect(makeQuery({ $ref: '#/components/schemas/status' })).toBe('Status2Schema')
    expect(makeQuery({ type: 'array', items: status })).toBe(
      'z.preprocess((val)=>(val===undefined||globalThis.Array.isArray(val)?val:[val]),z.array(StatusSchema))',
    )
  })

  it('reads the values of a form whose component extends another, those of both in its body part', () => {
    const extended = {
      ...components,
      Extended: {
        $ref: '#/components/schemas/Ranked',
        type: 'object',
        required: ['title'],
        properties: { title: { type: 'string' } },
      },
    }
    const { operations: ops, context: ctx } = makeColliding(extended, {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      requestBody: {
        required: true,
        content: {
          'application/x-www-form-urlencoded': {
            schema: { $ref: '#/components/schemas/Extended' },
          },
        },
      },
      responses: { '204': { description: 'No Content' } },
    })
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204,inputStructure:"detailed"})).input(z.object({params:z.object({id:z.string()}),body:z.object({rank:${READ_COUNT},title:z.string()})}))} as const`,
    )
  })

  it('reads the values of a form through the components in it, joined with parameters or not', () => {
    const schema = {
      type: 'object',
      required: ['count', 'best'],
      properties: { count: REF, best: { $ref: '#/components/schemas/Ranked' } },
    }
    const requestBody = {
      required: true,
      content: { 'application/x-www-form-urlencoded': { schema } },
    }
    const responses = { '204': { description: 'No Content' } }
    const id = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
    const fields = `count:${READ_COUNT},best:z.object({rank:${READ_COUNT}})`
    expect(
      makeContract(operationsOf({ '/pets': { post: { requestBody, responses } } }), makeContext()),
    ).toBe(
      `export const contract={postPets:oc.meta(openapi({method:"POST",path:"/pets",successStatus:204})).input(z.object({${fields}}))} as const`,
    )
    expect(
      makeContract(
        operationsOf({ '/pets/{id}': { put: { parameters: [id], requestBody, responses } } }),
        makeContext(),
      ),
    ).toBe(
      `export const contract={putPetsId:oc.meta(openapi({method:"PUT",path:"/pets/{id}",successStatus:204})).input(z.object({id:z.string(),${fields}}))} as const`,
    )
  })
})

describe('an object body whose properties are checked together, next to parameters', () => {
  const ID = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
  const NAME_OR_CODE = {
    type: 'object',
    properties: { name: { type: 'string' }, code: { type: 'integer' } },
    oneOf: [{ required: ['name'] }, { required: ['code'] }],
  }
  const ROUTE =
    'meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204,inputStructure:"detailed"}))'
  const operation = (schema: unknown) => ({
    parameters: [ID],
    requestBody: { required: true, content: json(schema) },
    responses: { '204': { description: 'No Content' } },
  })

  it('keeps the request in its parts for a oneOf of its keys, in both modes', () => {
    const { operations: ops, context: ctx } = makeColliding({}, operation(NAME_OR_CODE))
    const body =
      'z.intersection(z.looseObject({name:z.string().exactOptional(),code:z.int().exactOptional()}),z.xor([z.any().check((ctx)=>{const val=ctx.value;if(typeof val!==\'object\'||val===null||globalThis.Array.isArray(val))return;const result=z.looseObject({}).refine((val)=>["name"].every((key)=>globalThis.Object.hasOwn(val,key))).safeParse(val);if(!result.success){for(const issue of result.error.issues){ctx.issues.push({...issue,input:ctx.value,continue:true})}}}),z.any().check((ctx)=>{const val=ctx.value;if(typeof val!==\'object\'||val===null||globalThis.Array.isArray(val))return;const result=z.looseObject({}).refine((val)=>["code"].every((key)=>globalThis.Object.hasOwn(val,key))).safeParse(val);if(!result.success){for(const issue of result.error.issues){ctx.issues.push({...issue,input:ctx.value,continue:true})}}})]) as z.ZodType<unknown>)'
    const input = `.input(z.object({params:z.object({id:z.string()}),body:${body}}))`
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=os.${ROUTE}${input}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.${ROUTE}${input}} as const`,
    )
  })

  it.each([
    ['a component with a oneOf of its keys', { $ref: '#/components/schemas/Edit' }, NAME_OR_CODE],
    [
      'a component with minProperties',
      { $ref: '#/components/schemas/Edit' },
      { type: 'object', properties: { name: { type: 'string' } }, minProperties: 1 },
    ],
    [
      'a component that may be null',
      { $ref: '#/components/schemas/Edit' },
      { type: ['object', 'null'], properties: { name: { type: 'string' } } },
    ],
  ])('keeps the request in its parts for %s', (_, schema, component) => {
    const { operations: ops, context: ctx } = makeColliding({ Edit: component }, operation(schema))
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.${ROUTE}.input(z.object({params:z.object({id:z.string()}),body:EditSchema}))} as const`,
    )
  })

  it('joins the properties of a body with annotations and additionalProperties', () => {
    const { operations: ops, context: ctx } = makeColliding(
      {},
      operation({
        type: 'object',
        description: 'An edit',
        required: ['name'],
        properties: { name: { type: 'string' } },
        additionalProperties: false,
        'x-internal': true,
      }),
    )
    expect(makeContract(ops, ctx)).toBe(
      'export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204})).input(z.object({id:z.string(),name:z.string()}))} as const',
    )
  })
})

describe('an object body that requires a key it has no property for, next to parameters', () => {
  const ID = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
  const NOTE = { note: { type: ['string', 'null'] } }
  const ROUTE =
    'meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204,inputStructure:"detailed"}))'
  const operation = (schema: unknown) => ({
    parameters: [ID],
    requestBody: { required: true, content: json(schema) },
    responses: { '204': { description: 'No Content' } },
  })

  it('keeps the request in its parts, the body requiring the key and keeping its value, in both modes', () => {
    const { operations: ops, context: ctx } = makeColliding(
      {},
      operation({ type: 'object', properties: NOTE, required: ['payload'] }),
    )
    const input =
      '.input(z.object({params:z.object({id:z.string()}),body:z.looseObject({note:z.string().nullable().exactOptional()}).refine((val)=>["payload"].every((key)=>globalThis.Object.hasOwn(val,key)))}))'
    expect(makeServerProcedures(ops, ctx)).toBe(
      `export const postPetsId=os.${ROUTE}${input}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.${ROUTE}${input}} as const`,
    )
  })

  it.each([
    [
      'a component',
      { $ref: '#/components/schemas/Edit' },
      { type: 'object', properties: NOTE, required: ['payload'] },
      'EditSchema',
    ],
    [
      'a required beside a $ref',
      { $ref: '#/components/schemas/Edit', required: ['payload'] },
      { type: 'object', properties: NOTE },
      'z.intersection(EditSchema,z.any().check((ctx)=>{const val=ctx.value;if(typeof val!==\'object\'||val===null||globalThis.Array.isArray(val))return;const result=z.looseObject({}).refine((val)=>["payload"].every((key)=>globalThis.Object.hasOwn(val,key))).safeParse(val);if(!result.success){for(const issue of result.error.issues){ctx.issues.push({...issue,input:ctx.value,continue:true})}}}) as z.ZodType<unknown>)',
    ],
  ])('keeps the request in its parts for %s', (_, schema, component, body) => {
    const { operations: ops, context: ctx } = makeColliding({ Edit: component }, operation(schema))
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.${ROUTE}.input(z.object({params:z.object({id:z.string()}),body:${body}}))} as const`,
    )
  })

  it('joins the properties when each key it requires is one of them', () => {
    const { operations: ops, context: ctx } = makeColliding(
      {},
      operation({ type: 'object', properties: { ...NOTE, payload: {} }, required: ['payload'] }),
    )
    expect(makeContract(ops, ctx)).toBe(
      'export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:204})).input(z.object({id:z.string(),note:z.string().nullable().exactOptional(),payload:z.any()}))} as const',
    )
  })
})

describe('parameters the compact input would lose', () => {
  const NAME_BODY = {
    required: true,
    content: json({ type: 'object', required: ['name'], properties: { name: { type: 'string' } } }),
  }
  const OK = { '200': { description: 'OK' } }

  it('keeps the query of a POST apart from its body, in both modes', () => {
    const ops = operationsOf({
      '/jobs': {
        post: {
          parameters: [{ in: 'query', name: 'mode', required: true, schema: { type: 'string' } }],
          requestBody: NAME_BODY,
          responses: OK,
        },
      },
    })
    const chain =
      'meta(openapi({method:"POST",path:"/jobs",inputStructure:"detailed"})).input(z.object({query:z.object({mode:z.string()}),body:z.object({name:z.string()})}))'
    expect(makeServerProcedures(ops, context)).toBe(
      `export const postJobs=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, context)).toBe(`export const contract={postJobs:oc.${chain}} as const`)
  })

  it('keeps a query parameter apart from the path parameter of its name', () => {
    const ops = operationsOf({
      '/pets/{id}': {
        get: {
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string', pattern: '^P-' } },
            { in: 'query', name: 'id', required: true, schema: { type: 'integer', minimum: 1 } },
          ],
          responses: OK,
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getPetsId:oc.meta(openapi({method:"GET",path:"/pets/{id}",inputStructure:"detailed"})).input(z.object({params:z.object({id:z.string().regex(/^P-/)}),query:z.object({id:z.preprocess((val)=>typeof val===\'string\'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int().min(1))})}))} as const',
    )
  })

  it('keeps the query of a DELETE apart, with no body part when it has no body', () => {
    const ops = operationsOf({
      '/pets/{id}': {
        delete: {
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
            { in: 'query', name: 'force', schema: { type: 'string' } },
          ],
          responses: {},
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={deletePetsId:oc.meta(openapi({method:"DELETE",path:"/pets/{id}",successStatus:204,inputStructure:"detailed"})).input(z.object({params:z.object({id:z.string()}),query:z.object({force:z.string().exactOptional()}).exactOptional()}))} as const',
    )
  })

  it('keeps a body property apart from the path parameter of its name', () => {
    const ops = operationsOf({
      '/pets/{name}': {
        put: {
          parameters: [{ in: 'path', name: 'name', required: true, schema: { type: 'string' } }],
          requestBody: NAME_BODY,
          responses: OK,
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={putPetsName:oc.meta(openapi({method:"PUT",path:"/pets/{name}",inputStructure:"detailed"})).input(z.object({params:z.object({name:z.string()}),body:z.object({name:z.string()})}))} as const',
    )
  })

  it('joins the path and the query of a GET whose names differ', () => {
    const ops = operationsOf({
      '/pets/{id}': {
        get: {
          parameters: [
            { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
            { in: 'query', name: 'full', schema: { type: 'string' } },
          ],
          responses: OK,
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getPetsId:oc.meta(openapi({method:"GET",path:"/pets/{id}"})).input(z.object({id:z.string(),full:z.string().exactOptional()}))} as const',
    )
  })
})

describe('header parameters and form bodies', () => {
  const STORED = {
    '200': {
      description: 'Stored',
      content: json({
        type: 'object',
        properties: { size: { type: 'integer' } },
        required: ['size'],
      }),
    },
  }
  const AVATAR = {
    type: 'object',
    properties: { file: { type: 'string', format: 'binary' }, caption: { type: 'string' } },
    required: ['file'],
  }
  const INT =
    "z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int())"

  it('takes a header by its name in lower case, next to a multipart body, in both modes', () => {
    const ops = operationsOf({
      '/avatars': {
        post: {
          parameters: [
            { name: 'X-Tenant-Id', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: { required: true, content: { 'multipart/form-data': { schema: AVATAR } } },
          responses: STORED,
        },
      },
    })
    const chain = `meta(openapi({method:"POST",path:"/avatars",successDescription:"Stored",inputStructure:"detailed"})).input(z.object({headers:z.object({"x-tenant-id":z.string()}),body:z.object({file:z.file(),caption:z.string().exactOptional()})})).output(z.object({size:z.int()}))`
    expect(makeServerProcedures(ops, context)).toBe(
      `export const postAvatars=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, context)).toBe(
      `export const contract={postAvatars:oc.${chain}} as const`,
    )
  })

  it.each([
    ['X-Region', 'x-region'],
    ['x-region', 'X-Region'],
  ])(
    "takes the operation's header over the Path Item's %s when it is named %s, in both modes",
    (inherited, own) => {
      const ops = operationsOf({
        '/items': {
          parameters: [{ name: inherited, in: 'header', schema: { type: 'string' } }],
          get: {
            parameters: [
              {
                name: own,
                in: 'header',
                required: true,
                schema: { type: 'string', enum: ['east', 'west'] },
              },
            ],
            responses: { '204': { description: 'No Content' } },
          },
        },
      })
      expect(ops[0]?.parameters).toStrictEqual([
        {
          name: own,
          in: 'header',
          required: true,
          schema: { type: 'string', enum: ['east', 'west'] },
        },
      ])
      const chain =
        'meta(openapi({method:"GET",path:"/items",successStatus:204,inputStructure:"detailed"})).input(z.object({headers:z.object({"x-region":z.enum(["east","west"])})}))'
      expect(makeServerProcedures(ops, context)).toBe(
        `export const getItems=os.${chain}.handler(async({input})=>{})`,
      )
      expect(makeContract(ops, context)).toBe(
        `export const contract={getItems:oc.${chain}} as const`,
      )
    },
  )

  it('reads the values of a URL-encoded body from text', () => {
    const ops = operationsOf({
      '/login': {
        post: {
          requestBody: {
            required: true,
            content: {
              'application/x-www-form-urlencoded': {
                schema: {
                  type: 'object',
                  properties: { user: { type: 'string' }, remember: { type: 'integer' } },
                  required: ['user'],
                },
              },
            },
          },
          responses: { '204': { description: 'Signed in' } },
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      `export const contract={postLogin:oc.meta(openapi({method:"POST",path:"/login",successStatus:204,successDescription:"Signed in"})).input(z.object({user:z.string(),remember:${INT}.exactOptional()}))} as const`,
    )
  })

  it('reads a form body of a component from text, and joins its values with a path parameter', () => {
    const { operations: ops, context: ctx } = makeColliding(
      {
        Photo: {
          type: 'object',
          properties: { file: { type: 'string', format: 'binary' }, rank: { type: 'integer' } },
        },
      },
      {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          content: { 'multipart/form-data': { schema: { $ref: '#/components/schemas/Photo' } } },
        },
        responses: {},
      },
    )
    expect(makeContract(ops, ctx)).toBe(
      `export const contract={postPetsId:oc.meta(openapi({method:"POST",path:"/pets/{id}",successStatus:201})).input(z.object({id:z.string(),file:z.file().exactOptional(),rank:${INT}.exactOptional()}))} as const`,
    )
  })

  it('takes the JSON body before a form one', () => {
    const ops = operationsOf({
      '/avatars': {
        post: {
          requestBody: {
            content: {
              'multipart/form-data': { schema: AVATAR },
              'application/json': { schema: { type: 'string' } },
            },
          },
          responses: {},
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={postAvatars:oc.meta(openapi({method:"POST",path:"/avatars",successStatus:201})).input(z.string().optional())} as const',
    )
  })

  it('leaves out the headers OpenAPI ignores', () => {
    const ops = operationsOf({
      '/me': {
        get: {
          parameters: ['Accept', 'Content-Type', 'authorization'].map((name) => ({
            name,
            in: 'header',
            required: true,
            schema: { type: 'string' },
          })),
          responses: {},
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getMe:oc.meta(openapi({method:"GET",path:"/me"}))} as const',
    )
  })
})

/** `POST /pets` answering 201 with a `Location` header of `components.headers`, then `rest`. */
function aliased(headers: unknown, rest: { readonly [status: string]: unknown } = {}) {
  return {
    openapi: '3.1.0',
    info: { title: 'Pets', version: '1' },
    paths: {
      '/pets': {
        post: {
          responses: {
            '201': {
              description: 'Created',
              headers: { Location: { $ref: '#/components/headers/Link' } },
            },
            ...rest,
          },
        },
      },
    },
    components: { headers },
  }
}

describe('a 2XX response range', () => {
  const TITLE = {
    'application/json': {
      schema: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
    },
  }
  const OUTPUT = '.output(z.object({title:z.string()}))'

  it.each([
    ['get', '2XX', 'meta(openapi({method:"GET",path:"/items"}))'],
    ['get', '2xx', 'meta(openapi({method:"GET",path:"/items"}))'],
    ['post', '2XX', 'meta(openapi({method:"POST",path:"/items",successStatus:201}))'],
    ['delete', '2XX', 'meta(openapi({method:"DELETE",path:"/items"}))'],
  ] as const)(
    'checks the output at the conventional status of %s, alone as %s',
    (method, key, route) => {
      const ops = operationsOf({
        '/items': { [method]: { responses: { [key]: { description: 'OK', content: TITLE } } } },
      })
      expect(makeContract(ops, context)).toBe(
        `export const contract={${method}Items:oc.${route}${OUTPUT}} as const`,
      )
    },
  )

  it('answers a range without content at 204 for DELETE', () => {
    const ops = operationsOf({
      '/items': { delete: { responses: { '2XX': { description: 'Done' } } } },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={deleteItems:oc.meta(openapi({method:"DELETE",path:"/items",successStatus:204,successDescription:"Done"}))} as const',
    )
  })

  it('leaves the range to a declared 2xx status', () => {
    const ops = operationsOf({
      '/items': {
        get: {
          responses: {
            '2XX': { description: 'OK', content: TITLE },
            '200': {
              description: 'OK',
              content: { 'application/json': { schema: { type: 'string' } } },
            },
          },
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getItems:oc.meta(openapi({method:"GET",path:"/items"})).output(z.string())} as const',
    )
  })

  it('takes a required header of the range into the detailed output', () => {
    const ops = operationsOf({
      '/items': {
        get: {
          responses: {
            '2XX': {
              description: 'Listed',
              headers: { 'X-Total': { required: true, schema: { type: 'string' } } },
              content: TITLE,
            },
          },
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getItems:oc.meta(openapi({method:"GET",path:"/items",outputStructure:"detailed"})).output(z.object({status:z.literal(200).meta({description:"Listed"}),headers:z.object({"x-total":z.string()}),body:z.object({title:z.string()})}))} as const',
    )
  })
})

describe('several 2xx responses, or one with a required header', () => {
  const PET = { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } }
  const INT =
    "z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int())"

  it('describe the output per status, with its headers and body, in both modes', () => {
    const ops = operationsOf({
      '/planets/{id}': {
        put: {
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '201': {
              description: 'Created',
              headers: { Location: { required: true, schema: { type: 'string' } } },
              content: PET,
            },
            '200': { description: 'Updated', content: PET },
            '404': { description: 'No such planet', content: PET },
          },
        },
      },
    })
    const chain =
      'meta(openapi({method:"PUT",path:"/planets/{id}",outputStructure:"detailed"})).input(z.object({id:z.string()})).output(z.union([z.object({status:z.literal(200).meta({description:"Updated"}),body:PetSchema}),z.object({status:z.literal(201).meta({description:"Created"}),headers:z.object({location:z.string()}),body:PetSchema})])).errors({NOT_FOUND:{message:"No such planet",data:PetSchema}})'
    expect(makeServerProcedures(ops, context)).toBe(
      `export const putPlanetsId=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, context)).toBe(
      `export const contract={putPlanetsId:oc.${chain}} as const`,
    )
  })

  it.each([
    ['an integer', { type: 'integer' }],
    ['a $ref to one', { $ref: '#/components/schemas/Limit' }],
  ])(
    'is one object for one 2xx response with a required header of a component, %s read from text',
    (_, schema) => {
      const document = {
        openapi: '3.1.0',
        info: { title: 'Pets', version: '1' },
        paths: {
          '/pets': {
            get: {
              responses: {
                '200': {
                  description: 'OK',
                  headers: {
                    'X-Rate-Limit': { $ref: '#/components/headers/RateLimit' },
                    'X-Trace': { schema: { type: 'string' } },
                    'Content-Type': { required: true, schema: { type: 'string' } },
                  },
                  content: PET,
                },
              },
            },
          },
        },
        components: { headers: { RateLimit: { required: true, schema } } },
      }
      const limits = { ...schemas, Limit: { type: 'integer' } }
      const ctx = {
        ...context,
        schemas: limits as never,
        identifiers: makeSchemaIdentifiers(limits),
      }
      expect(makeContract(makeOperations(document as never), ctx)).toBe(
        `export const contract={getPets:oc.meta(openapi({method:"GET",path:"/pets",outputStructure:"detailed"})).output(z.object({status:z.literal(200).meta({description:"OK"}),headers:z.object({"x-rate-limit":${INT},"x-trace":z.string().exactOptional()}),body:PetSchema}))} as const`,
      )
    },
  )

  const TARGET = { required: true, schema: { type: 'string', minLength: 1 } }
  const DESCRIBED = {
    Target: TARGET,
    Link: { $ref: '#/components/headers/Target', description: 'Created resource' },
  }

  it('requires the header of an alias with a description of its own, next to another status, in both modes', () => {
    const ops = makeOperations(
      aliased(DESCRIBED, { '204': { description: 'No Content' } }) as never,
    )
    const chain =
      'meta(openapi({method:"POST",path:"/pets",outputStructure:"detailed"})).output(z.union([z.object({status:z.literal(201).meta({description:"Created"}),headers:z.object({location:z.string().min(1)})}),z.object({status:z.literal(204).meta({description:"No Content"})})]))'
    expect(makeServerProcedures(ops, context)).toBe(
      `export const postPets=os.${chain}.handler(async()=>{})`,
    )
    expect(makeContract(ops, context)).toBe(`export const contract={postPets:oc.${chain}} as const`)
  })

  it('keeps the detailed output for the alias as the one 2xx response, as for the header it names', () => {
    const chain =
      'export const contract={postPets:oc.meta(openapi({method:"POST",path:"/pets",outputStructure:"detailed"})).output(z.object({status:z.literal(201).meta({description:"Created"}),headers:z.object({location:z.string().min(1)})}))} as const'
    expect(makeContract(makeOperations(aliased(DESCRIBED) as never), context)).toBe(chain)
    expect(makeContract(makeOperations(aliased({ Link: TARGET }) as never), context)).toBe(chain)
    expect(makeUnresolvedHeaders(aliased(DESCRIBED) as never)).toStrictEqual([])
  })

  it('names each header whose $ref goes round in a cycle or points to no Header Object', () => {
    const document = aliased(
      {
        Link: { $ref: '#/components/headers/Target', description: 'Created resource' },
        Target: { $ref: '#/components/headers/Link' },
      },
      {
        '200': {
          description: 'OK',
          headers: {
            'X-Lost': { $ref: '#/components/headers/Lost' },
            'Content-Type': { $ref: '#/components/headers/Lost' },
          },
        },
        '404': {
          description: 'Not Found',
          headers: { 'X-Lost': { $ref: '#/components/headers/Lost' } },
        },
      },
    )
    expect(makeUnresolvedHeaders(document as never)).toStrictEqual([
      'paths./pets.post.responses.200.headers.X-Lost: #/components/headers/Lost points to no Header Object',
      'paths./pets.post.responses.201.headers.Location: #/components/headers/Link → #/components/headers/Target → #/components/headers/Link goes round in a cycle',
    ])
  })

  it('leaves the body out of a response without content, and keeps one of another media type', () => {
    const ops = operationsOf({
      '/pets': {
        put: {
          responses: {
            '200': {
              description: 'Replaced',
              content: { 'text/plain': { schema: { type: 'string' } } },
            },
            '204': { description: 'Unchanged' },
          },
        },
      },
    })
    expect(makeContract(ops, { ...context, lib: 'valibot' })).toBe(
      'export const contract={putPets:oc.meta(openapi({method:"PUT",path:"/pets",outputStructure:"detailed"})).output(v.union([v.object({status:v.pipe(v.literal(200),v.description("Replaced")),body:v.any()}),v.object({status:v.pipe(v.literal(204),v.description("Unchanged"))})]))} as const',
    )
    expect(makeContract(ops, { ...context, lib: 'arktype' })).toBe(
      'export const contract={putPets:oc.meta(openapi({method:"PUT",path:"/pets",outputStructure:"detailed"})).output(type({status:type("200").describe("Replaced"),body:type("unknown")}).or(type({status:type("204").describe("Unchanged")})))} as const',
    )
  })

  it('keeps the compact output for one 2xx response whose headers are all optional', () => {
    const ops = operationsOf({
      '/pets': {
        get: {
          responses: {
            '200': {
              description: 'Pets',
              headers: { 'X-Trace': { schema: { type: 'string' } } },
              content: PET,
            },
            '404': { description: 'None' },
          },
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getPets:oc.meta(openapi({method:"GET",path:"/pets",successDescription:"Pets"})).output(PetSchema).errors({NOT_FOUND:{message:"None"}})} as const',
    )
  })
})

describe('4xx and 5xx responses', () => {
  const PET = { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } }

  it('are typed errors under the code oRPC answers their status with, in both modes', () => {
    const document = {
      openapi: '3.1.0',
      info,
      paths: {
        '/pets/{id}': {
          put: {
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: {
              '200': { description: 'Updated', content: PET },
              '500': {
                description: 'Broken',
                content: {
                  'application/problem+json': {
                    schema: { type: 'object', properties: { title: { type: 'string' } } },
                  },
                },
              },
              '404': {
                description: 'No such pet',
                content: { 'application/json': { schema: { $ref: '#/components/schemas/Tag' } } },
              },
              '400': { $ref: '#/components/responses/Invalid' },
              '401': { description: '' },
              '409': { description: 'Taken', content: { 'text/plain': { schema: {} } } },
            },
          },
        },
      },
      components: {
        schemas,
        responses: { Invalid: { description: 'Invalid pet', content: PET } },
      },
    }
    const chain =
      'meta(openapi({method:"PUT",path:"/pets/{id}",successDescription:"Updated"})).input(z.object({id:z.string()})).output(PetSchema).errors({BAD_REQUEST:{message:"Invalid pet",data:PetSchema},UNAUTHORIZED:{},NOT_FOUND:{message:"No such pet",data:TagSchema},CONFLICT:{message:"Taken"},INTERNAL_SERVER_ERROR:{message:"Broken",data:z.object({title:z.string().exactOptional()})}})'
    const ops = makeOperations(document as never)
    expect(makeServerProcedures(ops, context)).toBe(
      `export const putPetsId=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, context)).toBe(
      `export const contract={putPetsId:oc.${chain}} as const`,
    )
    expect(makeSkippedErrorResponses(ops)).toStrictEqual([])
  })

  it('leave out a status no code answers with, a key that names no status and a lost $ref', () => {
    const ops = operationsOf({
      '/pets': {
        post: {
          responses: {
            '201': { description: 'Created', content: PET },
            '409': { $ref: '#/components/responses/Missing' },
            '423': { description: 'Locked' },
            '4XX': { description: 'Rejected' },
            default: { description: 'Failed', content: PET },
            '503': { description: 'Down' },
          },
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={postPets:oc.meta(openapi({method:"POST",path:"/pets",successStatus:201})).output(PetSchema).errors({SERVICE_UNAVAILABLE:{message:"Down"}})} as const',
    )
    expect(makeSkippedErrorResponses(ops)).toStrictEqual(['the 423 response of POST /pets'])
  })

  it('take the JSON media type before a +json one, and write the data in each library', () => {
    const ops = operationsOf({
      '/pets': {
        get: {
          responses: {
            '200': { description: 'OK', content: PET },
            '429': {
              description: 'Slow down',
              content: {
                'application/problem+json': { schema: { type: 'string' } },
                'application/json; charset=utf-8': {
                  schema: {
                    type: 'object',
                    required: ['retry'],
                    properties: { retry: { type: 'integer' } },
                  },
                },
              },
            },
          },
        },
      },
    })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getPets:oc.meta(openapi({method:"GET",path:"/pets"})).output(PetSchema).errors({TOO_MANY_REQUESTS:{message:"Slow down",data:z.object({retry:z.int()})}})} as const',
    )
    expect(makeContract(ops, { ...context, lib: 'valibot' })).toBe(
      'export const contract={getPets:oc.meta(openapi({method:"GET",path:"/pets"})).output(PetSchema).errors({TOO_MANY_REQUESTS:{message:"Slow down",data:v.object({retry:v.pipe(v.number(),v.integer())})}})} as const',
    )
    expect(makeContract(ops, { ...context, lib: 'arktype' })).toBe(
      'export const contract={getPets:oc.meta(openapi({method:"GET",path:"/pets"})).output(PetSchema).errors({TOO_MANY_REQUESTS:{message:"Slow down",data:type({retry:"number.integer"})}})} as const',
    )
  })
})

describe('the operationId of an operation', () => {
  it('is in the route after the path, in both modes, while the name stays that of method and path', () => {
    const ops = operationsOf({
      '/items': {
        get: {
          operationId: 'listItems',
          tags: ['items'],
          responses: {
            '200': {
              description: 'Items',
              content: json({ type: 'array', items: { type: 'string' } }),
            },
          },
        },
      },
    })
    const chain =
      'meta(openapi({method:"GET",path:"/items",operationId:"listItems",tags:["items"],successDescription:"Items"})).output(z.array(z.string()))'
    expect(makeServerProcedures(ops, context)).toBe(
      `export const getItems=os.${chain}.handler(async()=>{})`,
    )
    expect(makeContract(ops, context)).toBe(`export const contract={getItems:oc.${chain}} as const`)
  })

  it('is left out when it is empty', () => {
    const ops = operationsOf({ '/items': { get: { operationId: '', responses: {} } } })
    expect(makeContract(ops, context)).toBe(
      'export const contract={getItems:oc.meta(openapi({method:"GET",path:"/items"}))} as const',
    )
  })
})

describe('a HEAD operation', () => {
  it('is a procedure routed as HEAD, whose query is in the compact input as for GET', () => {
    const ops = operationsOf({
      '/files/{id}': {
        head: {
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'The headers of the file' } },
        },
      },
    })
    const chain =
      'meta(openapi({method:"HEAD",path:"/files/{id}",successDescription:"The headers of the file"})).input(z.object({id:z.string(),version:z.string().exactOptional()}))'
    expect(makeServerProcedures(ops, context)).toBe(
      `export const headFilesId=os.${chain}.handler(async({input})=>{})`,
    )
    expect(makeContract(ops, context)).toBe(
      `export const contract={headFilesId:oc.${chain}} as const`,
    )
  })
})

describe('makeContract', () => {
  it('builds one router, prefixing every path', () => {
    expect(
      makeContract(operations.slice(1, 2), { ...context, lib: 'valibot', prefix: '/v1' }),
    ).toBe(
      'export const contract={patchUsersId:oc.meta(openapi({method:"PATCH",path:"/v1/users/{id}",tags:["users"],summary:"Patch",deprecated:true,successStatus:202,successDescription:"Accepted for processing",inputStructure:"detailed"})).input(v.object({params:v.object({id:v.pipe(v.string(),v.regex(/^-?(?:0|[1-9]\\d*)$/),v.metadata({type:\'integer\'}),v.transform((input)=>globalThis.Number(input)),v.number(),v.safeInteger())}),query:v.object({"dry-run":v.pipe(v.string(),v.metadata({type:"boolean"}),v.pipe(v.string(),v.regex(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i),v.transform((input)=>/^(?:true|1|yes|on|y|enabled)$/i.test(input)))),filter:v.optional(v.object({q:v.exactOptional(v.string())}))}),headers:v.optional(v.object({"x-trace":v.optional(v.string())})),body:v.optional(v.object({id:v.string(),name:v.exactOptional(TagSchema)}))})).output(PetSchema)} as const',
    )
  })

  it('marks optional fields in the key for arktype', () => {
    expect(makeContract(operations.slice(1, 2), { ...context, lib: 'arktype' })).toBe(
      'export const contract={patchUsersId:oc.meta(openapi({method:"PATCH",path:"/users/{id}",tags:["users"],summary:"Patch",deprecated:true,successStatus:202,successDescription:"Accepted for processing",inputStructure:"detailed"})).input(type({params:type({id:type("string").pipe((data, ctx) => { const value = /^-?(?:0|[1-9]\\d*)$/.test(data) ? globalThis.Number(data) : globalThis.Number.NaN; return globalThis.Number.isSafeInteger(value) ? value : ctx.error("an integer") })}),query:type({"dry-run":type(/^(?:true|1|yes|on|y|enabled|false|0|no|off|n|disabled)$/i).pipe((data) => /^(?:true|1|yes|on|y|enabled)$/i.test(data)),"filter?":type({"q?":"string"})}),"headers?":type({"x-trace?":type("string")}),"body?":type({id:"string","name?":TagSchema}).or("undefined")})).output(PetSchema)} as const',
    )
  })

  it('is empty without operations', () => {
    expect(makeContract([], context)).toBe('')
  })

  it('writes each procedure inline in the router, which ends with `as const`', () => {
    expect(makeContract(operations.slice(2, 4), context)).toBe(
      'export const contract={postItems:oc.meta(openapi({method:"POST",path:"/items",successStatus:201})),deleteItems:oc.meta(openapi({method:"DELETE",path:"/items",successStatus:204}))} as const',
    )
  })
})

describe('makeContractImplementations', () => {
  it('implements the contract with one stub per procedure, which takes `input` only when there is one', () => {
    expect(makeContractImplementations(operations.slice(0, 2), context)).toBe(
      'const os=implement(contract)\n\nexport const get=os.get.handler(async()=>{})\nexport const patchUsersId=os.patchUsersId.handler(async({input})=>{})',
    )
  })

  it('starts the stubs from the os they import when they share one', () => {
    expect(makeContractImplementations(operations.slice(0, 1), context, true)).toBe(
      'export const get=os.get.handler(async()=>{})',
    )
  })
})

describe('makeImplementerModule', () => {
  it('exports the implementer of the contract alone', () => {
    expect(makeImplementerModule()).toBe('export const os=implement(contract)')
  })
})

describe('a keyword beside an anyOf or a oneOf, in a value that arrives as text', () => {
  const READ_COUNT = {
    zod: "z.union([z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int().min(1))]).check((ctx)=>{const val=ctx.value;if(!((typeof val !== 'number' && typeof val !== 'bigint' || val <= 5))){ctx.issues.push({code:'too_big',origin:typeof val,maximum:5,inclusive:true,input:val,continue:true})}})",
    valibot:
      "v.pipe(v.union([v.pipe(v.string(),v.regex(/^-?(?:0|[1-9]\\d*)$/),v.metadata({type:'integer',minimum:1}),v.transform((input)=>globalThis.Number(input)),v.number(),v.safeInteger(),v.minValue(1))]),v.check((input) => (typeof input !== 'number' && typeof input !== 'bigint' || input <= 5)))",
    arktype:
      'type("unknown").pipe((data, ctx) => { for (const branch of [type("string").pipe((data, ctx) => { const value = /^-?(?:0|[1-9]\\d*)$/.test(data) ? globalThis.Number(data) : globalThis.Number.NaN; return globalThis.Number.isSafeInteger(value) ? value : ctx.error("an integer") }).to("number.integer >= 1")]) { const out = branch(data); if (!(out instanceof type.errors)) return out } return ctx.error("one of the members") }).narrow((data: unknown) => (typeof data !== \'number\' && typeof data !== \'bigint\' || data <= 5))',
  } as const
  it.each(
    (['query', 'header', 'path'] as const).flatMap((location) =>
      (['anyOf', 'oneOf'] as const).flatMap((union) =>
        (['zod', 'valibot', 'arktype'] as const).map((lib) => [lib, union, location] as const),
      ),
    ),
  )('%s: checks the keyword beside a %s in a %s parameter (#214)', (lib, union, location) => {
    const schema = { [union]: [{ type: 'integer', minimum: 1 }], maximum: 5 }
    const contract = makeContract(makePets(location, schema), { ...context, lib })
    const suffix = location === 'header' ? '})}))} as const' : '}))} as const'
    expect(contract.slice(contract.indexOf('count:') + 'count:'.length, -suffix.length)).toBe(
      READ_COUNT[lib],
    )
  })
})

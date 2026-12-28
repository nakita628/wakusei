import type { OpenAPI } from 'oas-truth'
import { describe, expect, it } from 'vite-plus/test'

import { hoistSchemas } from './hoist.js'

const INFO = { title: 'T', version: '1' }
const PET = { type: 'object', properties: { name: { type: 'string' } } }

function document(rest: { readonly [k: string]: unknown }): OpenAPI {
  return { openapi: '3.1.0', info: INFO, ...rest }
}

/** The paths of a document with `POST /pets`, whose body and output are the schemas given. */
function postPets(bodySchema: unknown, outputSchema: unknown) {
  return {
    '/pets': {
      post: {
        requestBody: { content: { 'application/json': { schema: bodySchema } } },
        responses: {
          '200': { description: 'ok', content: { 'application/json': { schema: outputSchema } } },
        },
      },
    },
  }
}

describe('hoistSchemas', () => {
  it('leaves a document whose schemas refer to components.schemas only as it is', () => {
    const openapi = document({
      paths: {
        '/pets': {
          get: {
            responses: {
              '200': {
                description: 'ok',
                content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Pet: PET,
          Page: {
            type: 'object',
            properties: { pet: { $ref: '#/components/schemas/Pet/properties/name' } },
          },
        },
      },
    })
    expect(hoistSchemas(openapi)).toBe(openapi)
  })

  it('moves a schema a $ref points to in an operation into components.schemas', () => {
    const body = '#/paths/~1pets/post/requestBody/content/application~1json/schema'
    const ref = { $ref: '#/components/schemas/PathsPetsPostRequestBodyContentApplicationJson' }
    expect(
      hoistSchemas(
        document({
          paths: {
            '/pets': {
              post: {
                requestBody: { content: { 'application/json': { schema: PET } } },
                responses: {
                  '200': {
                    description: 'ok',
                    content: { 'application/json': { schema: { $ref: body } } },
                  },
                },
              },
            },
          },
        }),
      ),
    ).toStrictEqual(
      document({
        paths: {
          '/pets': {
            post: {
              requestBody: { content: { 'application/json': { schema: ref } } },
              responses: {
                '200': { description: 'ok', content: { 'application/json': { schema: ref } } },
              },
            },
          },
        },
        components: { schemas: { PathsPetsPostRequestBodyContentApplicationJson: PET } },
      }),
    )
  })

  it('points a $ref into the schema, and one in the schema to itself, at its entry', () => {
    const at = '#/components/parameters/Count/schema'
    expect(
      hoistSchemas(
        document({
          components: {
            parameters: {
              Count: {
                name: 'count',
                in: 'query',
                schema: {
                  type: 'object',
                  properties: { next: { $ref: at }, n: { type: 'integer' } },
                },
              },
            },
            schemas: {
              ComponentsParametersCount: { type: 'string' },
              N: { $ref: `${at}/properties/n` },
            },
          },
        }),
      ),
    ).toStrictEqual(
      document({
        components: {
          parameters: {
            Count: {
              name: 'count',
              in: 'query',
              schema: { $ref: '#/components/schemas/ComponentsParametersCount2' },
            },
          },
          schemas: {
            ComponentsParametersCount: { type: 'string' },
            N: { $ref: '#/components/schemas/ComponentsParametersCount2/properties/n' },
            ComponentsParametersCount2: {
              type: 'object',
              properties: {
                next: { $ref: '#/components/schemas/ComponentsParametersCount2' },
                n: { type: 'integer' },
              },
            },
          },
        },
      }),
    )
  })

  it('leaves a $ref that is no schema, and one in an example, as it is', () => {
    const openapi = document({
      paths: {
        '/a': {
          get: {
            parameters: [{ $ref: '#/paths/~1b/get/parameters/0' }],
            responses: {
              '200': {
                description: 'ok',
                content: {
                  'application/json': {
                    schema: { type: 'string' },
                    example: { $ref: '#/paths/~1b/get/parameters/0/schema' },
                  },
                },
              },
            },
          },
        },
        '/b': {
          get: {
            parameters: [{ name: 'n', in: 'query', schema: { type: 'integer' } }],
            responses: { '204': { description: 'ok' } },
          },
        },
      },
    })
    expect(hoistSchemas(openapi)).toBe(openapi)
  })

  it('moves the whole schema when a $ref into a part of it comes first', () => {
    const at = '#/paths/~1a/get/parameters/0/schema'
    const entry = '#/components/schemas/PathsAGetParameters0'
    expect(
      hoistSchemas(
        document({
          paths: {
            '/a': {
              get: {
                parameters: [{ name: 'n', in: 'query', schema: PET }],
                responses: { '204': { description: 'ok' } },
              },
            },
          },
          components: {
            schemas: { Name: { $ref: `${at}/properties/name` }, Pet: { $ref: at } },
          },
        }),
      ),
    ).toStrictEqual(
      document({
        paths: {
          '/a': {
            get: {
              parameters: [{ name: 'n', in: 'query', schema: { $ref: entry } }],
              responses: { '204': { description: 'ok' } },
            },
          },
        },
        components: {
          schemas: {
            Name: { $ref: `${entry}/properties/name` },
            Pet: { $ref: entry },
            PathsAGetParameters0: PET,
          },
        },
      }),
    )
  })

  it('moves a schema a moved one refers to, and reads contentSchema', () => {
    expect(
      hoistSchemas(
        document({
          definitions: {
            Pet: { type: 'object', properties: { tag: { $ref: '#/definitions/Tag' } } },
            Tag: { type: 'string', contentSchema: { $ref: '#/definitions/Pet' } },
          },
          components: { schemas: { Pet: { $ref: '#/definitions/Pet' } } },
        }),
      ),
    ).toStrictEqual(
      document({
        definitions: {
          Pet: { $ref: '#/components/schemas/DefinitionsPet' },
          Tag: { $ref: '#/components/schemas/DefinitionsTag' },
        },
        components: {
          schemas: {
            Pet: { $ref: '#/components/schemas/DefinitionsPet' },
            DefinitionsPet: {
              type: 'object',
              properties: { tag: { $ref: '#/components/schemas/DefinitionsTag' } },
            },
            DefinitionsTag: {
              type: 'string',
              contentSchema: { $ref: '#/components/schemas/DefinitionsPet' },
            },
          },
        },
      }),
    )
  })

  it('reads components by the structure of the document, whatever their names', () => {
    const at = '#/components/headers/schema/schema'
    expect(
      hoistSchemas(
        document({
          components: {
            headers: { schema: { schema: PET } },
            schemas: { example: { $ref: at }, 'x-pet': { $ref: at } },
          },
        }),
      ),
    ).toStrictEqual(
      document({
        components: {
          headers: { schema: { schema: { $ref: '#/components/schemas/ComponentsHeadersSchema' } } },
          schemas: {
            example: { $ref: '#/components/schemas/ComponentsHeadersSchema' },
            'x-pet': { $ref: '#/components/schemas/ComponentsHeadersSchema' },
            ComponentsHeadersSchema: PET,
          },
        },
      }),
    )
  })

  it('moves nothing a $ref points to that is no schema', () => {
    const openapi = document({
      components: {
        parameters: { Count: { name: 'count', in: 'query', schema: { type: 'integer' } } },
        schemas: { Count: { $ref: '#/components/parameters/Count' }, All: { $ref: '#/paths' } },
      },
      paths: {},
    })
    expect(hoistSchemas(openapi)).toBe(openapi)
  })

  it('points a $ref to a bare $ref where that one points, and keeps a $ref with keywords in place', () => {
    const body = '#/paths/~1pets/post/requestBody/content/application~1json/schema'
    const output = '#/paths/~1pets/post/responses/200/content/application~1json/schema'
    const pet = { $ref: '#/components/schemas/Pet' }
    const narrowed = { $ref: '#/components/schemas/Pet', required: ['name'] }
    expect(
      hoistSchemas(
        document({
          paths: postPets({ ...pet, description: 'A pet' }, narrowed),
          components: { schemas: { Pet: PET, A: { $ref: body }, B: { $ref: output } } },
        }),
      ),
    ).toStrictEqual(
      document({
        paths: postPets({ ...pet, description: 'A pet' }, narrowed),
        components: {
          schemas: {
            Pet: PET,
            A: pet,
            B: { $ref: '#/components/schemas/PathsPetsPostResponses200ContentApplicationJson' },
            PathsPetsPostResponses200ContentApplicationJson: narrowed,
          },
        },
      }),
    )
  })
})

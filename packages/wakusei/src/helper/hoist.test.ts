import type { OpenAPI } from 'oas-truth'
import { describe, expect, it } from 'vite-plus/test'

import { hoistSchemas } from './hoist.js'

const INFO = { title: 'T', version: '1' }
const PET = { type: 'object', properties: { name: { type: 'string' } } }

function document(rest: { readonly [k: string]: unknown }): OpenAPI {
  return { openapi: '3.1.0', info: INFO, ...rest }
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
})

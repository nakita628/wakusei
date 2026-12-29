import { makeAdapter } from 'oas-truth'
import { describe, expect, it } from 'vite-plus/test'

import { makeComponentCode } from './components.js'

describe('makeComponentCode', () => {
  it('checks a keyword beside an allOf or a $ref in a parameter (#208)', () => {
    const components = {
      schemas: { Count: { type: 'integer', minimum: 1 } },
      parameters: {
        Limit: {
          name: 'limit',
          in: 'query',
          schema: { allOf: [{ $ref: '#/components/schemas/Count' }], maximum: 5 },
        },
        Max: {
          name: 'max',
          in: 'query',
          schema: { $ref: '#/components/schemas/Count', maximum: 5 },
        },
      },
    }
    const coerced =
      "z.preprocess((val)=>typeof val==='string'&&/^-?(?:0|[1-9]\\d*)$/.test(val)?globalThis.Number(val):val,z.number().int().min(1).max(5))"
    expect(
      makeComponentCode('parameters', components as never, makeAdapter('zod'), {
        readonly: false,
        exportTypes: false,
      }),
    ).toBe(`export const LimitParamsSchema=${coerced}\n\nexport const MaxParamsSchema=${coerced}`)
  })
})

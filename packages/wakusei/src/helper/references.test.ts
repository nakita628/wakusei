import { describe, expect, it } from 'vite-plus/test'

import { inlineReferences, isAnnotation, isBareReference } from './references.js'

function ref(name: string, beside: { readonly [k: string]: unknown } = {}) {
  return { $ref: `#/components/schemas/${name}`, ...beside }
}

const COUNT = { type: 'integer', minimum: 1 }
const NAME = { type: 'string', minLength: 1 }
const NAMED = { type: 'object', required: ['name'], properties: { name: NAME } }

const schemas = {
  Count: COUNT,
  Total: ref('Count'),
  Described: { ...COUNT, description: 'A count' },
  Name: NAME,
  Named: NAMED,
  Ranked: { type: 'object', required: ['rank'], properties: { rank: ref('Count') } },
  Closed: { ...NAMED, additionalProperties: false },
  Level: { type: 'integer', enum: [1, 2, 3] },
  Positive: { type: 'number', minimum: 0, exclusiveMinimum: true },
  Negative: { type: 'number', maximum: 0, exclusiveMaximum: true },
  Loop: ref('Loop'),
  Node: {
    type: 'object',
    properties: { id: ref('Count'), children: { type: 'array', items: ref('Node') } },
  },
  Order: { type: 'object', properties: { total: ref('Count'), customer: ref('Customer') } },
  Customer: {
    type: 'object',
    properties: { age: ref('Count'), orders: { type: 'array', items: ref('Order') } },
  },
  Person: { type: 'object', properties: { age: ref('Count'), manager: ref('Employee') } },
  Employee: { allOf: [ref('Person'), { type: 'object', properties: { salary: ref('Count') } }] },
}

/** `schema` with its references inlined, for a reader that reads strings as JSON does. */
function inline(schema: unknown) {
  return inlineReferences(schema as never, schemas as never, (component) => {
    const holds = JSON.stringify(component)
    return !holds.includes('"integer"') && !holds.includes('"number"')
  })
}

describe('inlineReferences', () => {
  it.each([
    ['a $ref', ref('Count'), COUNT],
    ['a $ref to a $ref', ref('Total'), COUNT],
    ['a $ref into a component', { $ref: '#/components/schemas/Ranked/properties/rank' }, COUNT],
    [
      'the annotations beside a $ref',
      ref('Count', { description: 'How many', default: 2, 'x-internal': true }),
      { ...COUNT, description: 'How many', default: 2, 'x-internal': true },
    ],
    [
      'the description beside a $ref over the one of the component',
      ref('Described', { description: 'How many' }),
      { ...COUNT, description: 'How many' },
    ],
    ['a keyword beside a $ref', ref('Count', { maximum: 5 }), { ...COUNT, maximum: 5 }],
    ['the higher minimum', ref('Count', { minimum: 4 }), { ...COUNT, minimum: 4 }],
    ['the minimum of the component', ref('Count', { minimum: 0 }), COUNT],
    [
      'the lower maximum',
      { allOf: [ref('Count'), { maximum: 9 }, { maximum: 5 }] },
      { ...COUNT, maximum: 5 },
    ],
    ['the one member of an allOf', { allOf: [ref('Count')], default: 2 }, { ...COUNT, default: 2 }],
    [
      'the items of an array',
      { type: 'array', items: ref('Count') },
      { type: 'array', items: COUNT },
    ],
    [
      'the items of a tuple',
      { type: 'array', prefixItems: [ref('Count'), ref('Name')], items: false },
      { type: 'array', prefixItems: [COUNT, ref('Name')], items: false },
    ],
    [
      'the values of an object',
      { type: 'object', properties: { rank: ref('Count') }, additionalProperties: ref('Count') },
      { type: 'object', properties: { rank: COUNT }, additionalProperties: COUNT },
    ],
    [
      'the members of an anyOf',
      { anyOf: [ref('Count'), { type: 'null' }] },
      { anyOf: [COUNT, { type: 'null' }] },
    ],
    [
      'an object and the keys beside its $ref',
      ref('Ranked', { required: ['size'], properties: { size: { type: 'integer' } } }),
      {
        type: 'object',
        required: ['rank', 'size'],
        properties: { rank: COUNT, size: { type: 'integer' } },
      },
    ],
    [
      'an object and the additionalProperties: true beside its $ref',
      ref('Ranked', { additionalProperties: true }),
      {
        type: 'object',
        required: ['rank'],
        properties: { rank: COUNT },
        additionalProperties: true,
      },
    ],
    [
      'a property of two members of an allOf',
      { allOf: [ref('Ranked'), { properties: { rank: { maximum: 5 } } }] },
      { type: 'object', required: ['rank'], properties: { rank: { ...COUNT, maximum: 5 } } },
    ],
    [
      'a component of strings in an allOf whose text is read',
      { allOf: [ref('Named'), ref('Ranked')] },
      { type: 'object', required: ['name', 'rank'], properties: { name: NAME, rank: COUNT } },
    ],
  ])('reads %s as if written in its place', (_, schema, expected) => {
    expect(inline(schema)).toStrictEqual(expected)
  })

  it.each([
    ['a component read as it is declared', ref('Name')],
    ['the keywords beside one', ref('Name', { maxLength: 5, default: 'a' })],
    ['an allOf of components read as they are declared', { allOf: [ref('Named'), ref('Name')] }],
    ['a $ref to nothing', ref('Missing')],
    ['a $ref back to itself', ref('Loop')],
    ['a boolean schema', true],
    ['a boolean schema in an allOf', { allOf: [ref('Count'), true] }],
    [
      'a boolean property of one of two schemas',
      ref('Ranked', { properties: { rank: true, size: { type: 'integer' } } }),
    ],
    ['a keyword each schema has a value of its own for', ref('Level', { enum: [3, 4] })],
    ['a bound of another type', ref('Count', { minimum: '4' })],
    ['a multipleOf of each', { allOf: [ref('Count', { multipleOf: 2 }), { multipleOf: 3 }] }],
    [
      'additionalProperties beside the properties of another schema',
      ref('Closed', { properties: { rank: { type: 'integer' } } }),
    ],
    [
      'additionalProperties beside the patternProperties of another schema',
      ref('Closed', { patternProperties: { '^size': { type: 'integer' } } }),
    ],
    [
      'additionalProperties beside the $ref to an object with properties',
      ref('Ranked', { additionalProperties: false }),
    ],
    ['an exclusiveMinimum flag beside the minimum of another', ref('Positive', { minimum: 5 })],
    ['an exclusiveMaximum flag beside the maximum of another', ref('Negative', { maximum: -5 })],
    [
      'the members a discriminator names',
      { oneOf: [ref('Ranked'), ref('Node')], discriminator: { propertyName: 'kind' } },
    ],
  ])('keeps %s as the document has it', (_, schema) => {
    expect(inline(schema)).toStrictEqual(schema)
  })

  it('reads a component that refers to itself down to that $ref', () => {
    expect(inline(ref('Node'))).toStrictEqual({
      type: 'object',
      properties: { id: COUNT, children: { type: 'array', items: ref('Node') } },
    })
  })

  it('reads one of two components that refer to each other, wherever it starts', () => {
    expect(inline({ type: 'array', items: ref('Order') })).toStrictEqual({
      type: 'array',
      items: { type: 'object', properties: { total: COUNT, customer: ref('Customer') } },
    })
    expect(inline(ref('Customer'))).toStrictEqual({
      type: 'object',
      properties: { age: COUNT, orders: { type: 'array', items: ref('Order') } },
    })
  })

  it('reads the component another extends, though it refers back to that', () => {
    expect(inline(ref('Employee'))).toStrictEqual({
      type: 'object',
      properties: { age: COUNT, manager: ref('Employee'), salary: COUNT },
    })
  })
})

describe('isBareReference', () => {
  it.each([
    [ref('Count'), true],
    [ref('Count', { description: 'How many', default: 2, 'x-internal': true }), true],
    [ref('Count', { maximum: 5 }), false],
    [COUNT, false],
  ])('is whether nothing beside the $ref of %j checks a value', (schema, expected) => {
    expect(isBareReference(schema as never)).toBe(expected)
  })
})

describe('isAnnotation', () => {
  it.each([
    ['description', true],
    ['x-internal', true],
    ['$ref', false],
    ['minimum', false],
  ])('is whether %s checks nothing', (key, expected) => {
    expect(isAnnotation(key)).toBe(expected)
  })
})

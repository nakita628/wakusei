import { describe, expect, it } from 'vite-plus/test'

import { makeSchemaDeclarations } from './schemas.js'

const schemas = {
  Tag: { type: 'string' },
  Pet: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' }, tag: { $ref: '#/components/schemas/Tag' } },
  },
  Node: {
    type: 'object',
    properties: { children: { type: 'array', items: { $ref: '#/components/schemas/Node' } } },
  },
  A: { type: 'object', properties: { b: { $ref: '#/components/schemas/B' } } },
  B: { type: 'object', properties: { a: { $ref: '#/components/schemas/A' } } },
} as const

function codes(lib: 'zod' | 'valibot' | 'arktype') {
  return makeSchemaDeclarations(schemas as never, lib).map((d) => d.code)
}

describe('makeSchemaDeclarations', () => {
  it('zod: declares dependencies first and makes only cycle references lazy', () => {
    expect(codes('zod')).toStrictEqual([
      'export const TagSchema=z.string()\n\nexport type Tag=z.infer<typeof TagSchema>',
      'export const PetSchema=z.object({name:z.string(),tag:TagSchema.exactOptional()})\n\nexport type Pet=z.infer<typeof PetSchema>',
      'export type Node={"children"?:(Node)[]}\n\nexport const NodeSchema:z.ZodType<Node>=z.object({children:z.array(z.lazy(() => NodeSchema)).exactOptional()})',
      'export type A={"b"?:z.infer<typeof BSchema>}\n\nexport const ASchema:z.ZodType<A>=z.object({b:z.lazy(() => BSchema).exactOptional()})',
      'export type B={"a"?:z.infer<typeof ASchema>}\n\nexport const BSchema:z.ZodType<B>=z.object({a:z.lazy(() => ASchema).exactOptional()})',
    ])
  })

  it('valibot: annotates recursive declarations with GenericSchema over a | undefined helper', () => {
    expect(codes('valibot')).toStrictEqual([
      'export const TagSchema=v.string()\n\nexport type Tag=v.InferOutput<typeof TagSchema>',
      'export const PetSchema=v.object({name:v.string(),tag:v.exactOptional(TagSchema)})\n\nexport type Pet=v.InferOutput<typeof PetSchema>',
      'export type Node={"children"?:(Node)[]|undefined}\n\nexport const NodeSchema:v.GenericSchema<Node>=v.object({children:v.exactOptional(v.array(v.lazy(() => NodeSchema)))})',
      'export type A={"b"?:v.InferOutput<typeof BSchema>|undefined}\n\ntype AInput={"b"?:v.InferInput<typeof BSchema>|undefined}\n\nexport const ASchema:v.GenericSchema<AInput,A>=v.object({b:v.exactOptional(v.lazy(() => BSchema))})',
      'export type B={"a"?:v.InferOutput<typeof ASchema>|undefined}\n\ntype BInput={"a"?:v.InferInput<typeof ASchema>|undefined}\n\nexport const BSchema:v.GenericSchema<BInput,B>=v.object({a:v.exactOptional(v.lazy(() => ASchema))})',
    ])
  })

  it('arktype: gives each cycle one scope container', () => {
    expect(codes('arktype')).toStrictEqual([
      'export const TagSchema=type("string")\n\nexport type Tag=typeof TagSchema.infer',
      'export const PetSchema=type({name:"string","tag?":TagSchema}).and(type("object").narrow((data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")))\n\nexport type Pet=typeof PetSchema.infer',
      'export const NodeSchema=scope({NodeSchema:[{"children?":"NodeSchema[]"},"&",["object",":",(data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")]]}).export().NodeSchema\n\nexport type Node=typeof NodeSchema.infer',
      'export const ASchema=scope({BSchema:[{"a?":"ASchema"},"&",["object",":",(data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")]],ASchema:[{"b?":"BSchema"},"&",["object",":",(data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")]]}).export().ASchema\n\nexport type A=typeof ASchema.infer',
      'export const BSchema=scope({BSchema:[{"a?":"ASchema"},"&",["object",":",(data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")]],ASchema:[{"b?":"BSchema"},"&",["object",":",(data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")]]}).export().BSchema\n\nexport type B=typeof BSchema.infer',
    ])
  })

  it('aliases a reference leaving an arktype cycle to the declared schema', () => {
    const tagged = {
      Tag: { type: 'string' },
      Node: {
        type: 'object',
        properties: {
          tag: { $ref: '#/components/schemas/Tag' },
          next: { $ref: '#/components/schemas/Node' },
        },
      },
    }
    expect(makeSchemaDeclarations(tagged as never, 'arktype').map((d) => d.code)).toStrictEqual([
      'export const TagSchema=type("string")\n\nexport type Tag=typeof TagSchema.infer',
      'export const NodeSchema=scope({TagSchema:TagSchema,NodeSchema:[{"tag?":"TagSchema","next?":"NodeSchema"},"&",["object",":",(data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")]]}).export().NodeSchema\n\nexport type Node=typeof NodeSchema.infer',
    ])
  })

  it.each([
    [
      'zod',
      `export const LimitedSchema=z.intersection(CountSchema,z.any().check((ctx)=>{const val=ctx.value;if(!((typeof val !== 'number' && typeof val !== 'bigint' || val <= 5))){ctx.issues.push({code:'too_big',origin:typeof val,maximum:5,inclusive:true,input:val,continue:true})}}) as z.ZodType<unknown>)`,
    ],
    [
      'valibot',
      `export const LimitedSchema=v.intersect([CountSchema,v.pipe(v.unknown(),v.check((input) => (typeof input !== 'number' && typeof input !== 'bigint' || input <= 5)))])`,
    ],
    [
      'arktype',
      `export const LimitedSchema=type(CountSchema).and(type("unknown").narrow((data) => (typeof data !== 'number' && typeof data !== 'bigint' || data <= 5)))`,
    ],
  ] as const)(
    '%s: checks a keyword beside an allOf without a type of its own, typed by the allOf (#208, #218)',
    (lib, limited) => {
      const narrowed = {
        Count: { type: 'integer', minimum: 1 },
        Limited: { allOf: [{ $ref: '#/components/schemas/Count' }], maximum: 5 },
      }
      expect(
        makeSchemaDeclarations(narrowed as never, lib, { exportTypes: false }).map(
          (d) => d.code,
        )[1],
      ).toBe(limited)
    },
  )

  it.each([
    [
      'zod',
      'export const RecordSchema=z.object({a:z.string().exactOptional()})\n\nexport type RecordType=z.infer<typeof RecordSchema>',
    ],
    [
      'valibot',
      'export const RecordSchema=v.object({a:v.exactOptional(v.string())})\n\nexport type RecordType=v.InferOutput<typeof RecordSchema>',
    ],
    [
      'arktype',
      'export const RecordSchema=type({"a?":"string"}).and(type("object").narrow((data, ctx) => !globalThis.Array.isArray(data) && typeof data !== "function" || ctx.mustBe("an object")))\n\nexport type RecordType=typeof RecordSchema.infer',
    ],
  ] as const)(
    '%s: keeps a type named after its key apart from a global type (#217)',
    (lib, code) => {
      const declarations = makeSchemaDeclarations(
        { Record: { type: 'object', properties: { a: { type: 'string' } } } } as never,
        lib,
      )
      expect(declarations.map((d) => [d.typeName, d.code])).toStrictEqual([['RecordType', code]])
    },
  )

  it("keeps a type named after its key apart from another kind's constant (#219)", () => {
    const errorSchemas = { ErrorResponse: { type: 'object' } }
    const components = { schemas: errorSchemas, responses: { Error: { description: 'error' } } }
    expect(
      makeSchemaDeclarations(errorSchemas as never, 'zod', {
        components: components as never,
      }).map((d) => d.typeName),
    ).toStrictEqual(['ErrorResponseType'])
  })

  it('omits the inferred type when exportTypes is false', () => {
    expect(
      makeSchemaDeclarations({ Tag: { type: 'string' } } as never, 'zod', {
        exportTypes: false,
      }).map((d) => d.code),
    ).toStrictEqual(['export const TagSchema=z.string()'])
  })

  it('names split files after the identifier', () => {
    expect(
      makeSchemaDeclarations(schemas as never, 'zod').map((d) => [d.name, d.varName, d.fileName]),
    ).toStrictEqual([
      ['Tag', 'TagSchema', 'tag'],
      ['Pet', 'PetSchema', 'pet'],
      ['Node', 'NodeSchema', 'node'],
      ['A', 'ASchema', 'a'],
      ['B', 'BSchema', 'b'],
    ])
  })
})

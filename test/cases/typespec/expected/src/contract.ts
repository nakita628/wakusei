import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as v from 'valibot'

type PetType = { id: number; name: string; children?: PetType[] | undefined }

export const PetSchema: v.GenericSchema<PetType> = v.object({
  id: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(-2147483648),
    v.maxValue(2147483647),
    v.minValue(1),
  ),
  name: v.string(),
  children: v.exactOptional(v.array(v.lazy(() => PetSchema))),
})

export type PetSchema = v.InferOutput<typeof PetSchema>

export const NotFoundSchema = v.object({ message: v.string() })

export type NotFoundSchema = v.InferOutput<typeof NotFoundSchema>

export const contract = {
  getPets: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/pets',
        operationId: 'PetsApi_list',
        successDescription: 'The request has succeeded.',
      }),
    )
    .input(
      v.object({
        limit: v.optional(
          v.pipe(
            v.string(),
            v.regex(/^-?(?:0|[1-9]\d*)$/),
            v.metadata({
              type: 'integer',
              format: 'int32',
              minimum: -2147483648,
              maximum: 2147483647,
            }),
            v.transform((input) => globalThis.Number(input)),
            v.number(),
            v.safeInteger(),
            v.minValue(-2147483648),
            v.maxValue(2147483647),
          ),
        ),
      }),
    )
    .output(v.array(PetSchema)),
  postPets: oc
    .meta(
      openapi({
        method: 'POST',
        path: '/pets',
        operationId: 'PetsApi_create',
        successStatus: 201,
        successDescription:
          'The request has succeeded and a new resource has been created as a result.',
      }),
    )
    .input(PetSchema)
    .output(PetSchema),
  getPetsPetId: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/pets/{petId}',
        operationId: 'PetsApi_read',
        successDescription: 'The request has succeeded.',
      }),
    )
    .input(
      v.object({
        petId: v.pipe(
          v.string(),
          v.regex(/^-?(?:0|[1-9]\d*)$/),
          v.metadata({
            type: 'integer',
            format: 'int32',
            minimum: -2147483648,
            maximum: 2147483647,
          }),
          v.transform((input) => globalThis.Number(input)),
          v.number(),
          v.safeInteger(),
          v.minValue(-2147483648),
          v.maxValue(2147483647),
        ),
      }),
    )
    .output(PetSchema)
    .errors({
      NOT_FOUND: {
        message: 'The server cannot find the requested resource.',
        data: NotFoundSchema,
      },
    }),
} as const

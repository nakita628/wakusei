import type { Schema } from 'oas-truth'
import { makeAdapter, makeSchemaDeclarations as declareSchemas } from 'oas-truth'

import type { SchemaLib } from '../helper/library.js'

/**
 * One `export const <X>Schema=...` declaration per `components.schemas` entry, through
 * oas-truth: dependency-first order, `$ref` cycles and colliding names are its job. With
 * `exportTypes`, the type beside it is named after the key
 * (`export type Post = z.infer<typeof PostSchema>`). A component that a request or a response
 * reads otherwise (a required `readOnly` or `writeOnly` property) is also declared for that
 * direction, as `PostRequestSchema` and `PostResponseSchema`.
 */
export function makeSchemaDeclarations(
  schemas: { readonly [k: string]: Schema },
  lib: SchemaLib,
  options?: { readonly exportTypes?: boolean },
) {
  return declareSchemas(schemas, makeAdapter(lib), {
    exportTypes: options?.exportTypes ?? true,
  })
}

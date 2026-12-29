import type { Components, Schema, SchemaDeclaration } from 'oas-truth'
import { makeAdapter, makeSchemaDeclarations as declareSchemas } from 'oas-truth'

import type { SchemaLib } from '../helper/library.js'

/**
 * One `export const <X>Schema=...` declaration per `components.schemas` entry, through
 * oas-truth: dependency-first order, `$ref` cycles and colliding names are its job. With
 * `exportTypes`, the type beside it is named after the key
 * (`export type Post = z.infer<typeof PostSchema>`), or the key with `Type` after it where that
 * name would hide a global type (`RecordType`) or take the constant of another kind in
 * `components` (`ErrorResponseType` beside the response `Error`). A component that a request or a response
 * reads otherwise (a required `readOnly` or `writeOnly` property) is also declared for that
 * direction, as `PostRequestSchema` and `PostResponseSchema`, which the modules of the other
 * Components kinds name; the procedures name `PostSchema` still.
 */
export function makeSchemaDeclarations(
  schemas: { readonly [k: string]: Schema },
  lib: SchemaLib,
  options?: { readonly exportTypes?: boolean; readonly components?: Components },
) {
  return declareSchemas(schemas, makeAdapter(lib), {
    exportTypes: options?.exportTypes ?? true,
    ...(options?.components === undefined ? {} : { components: options.components }),
  })
}

/**
 * The statements an earlier wakusei wrote beside `declarations` that this one writes no more,
 * for the merge of a single-file server to retire (`mergeProcedureFile`): the type named after
 * the constant, `export type PetSchema=z.infer<typeof PetSchema>`, whose place the type named
 * after the key takes, and the type named after the key where this one has `Type` after it
 * (`export type Error=z.infer<typeof ErrorSchema>`, now `ErrorType`). It does not read the
 * schema, so it reads the same whatever the document says. The type a recursive schema's
 * annotation named (`type NodeType`) goes as a type only the generator's declarations read.
 */
export function makeRetiredSchemaStatements(
  declarations: readonly SchemaDeclaration[],
  lib: SchemaLib,
) {
  const adapter = makeAdapter(lib)
  return declarations.flatMap((declaration) => [
    adapter.renderTypeInfer(declaration.varName, declaration.varName),
    ...(declaration.typeName === declaration.name
      ? []
      : [adapter.renderTypeInfer(declaration.varName, declaration.name)]),
  ])
}

import type { Schema, SchemaDeclaration } from 'oas-truth'
import { makeAdapter, makeSchemaDeclarations as declareSchemas } from 'oas-truth'
import type { Node } from 'oxc-parser'

import type { SchemaLib } from '../helper/library.js'
import { descendantsWhere, parseSource, textOf } from '../helper/syntax.js'

/**
 * One `export const <X>Schema=...` declaration per `components.schemas` entry, through
 * oas-truth: dependency-first order, `$ref` cycles and colliding names are its job. With
 * `exportTypes`, the type beside it is named after the key
 * (`export type Post = z.infer<typeof PostSchema>`). A component that a request or a response
 * reads otherwise (a required `readOnly` or `writeOnly` property) is also declared for that
 * direction, as `PostRequestSchema` and `PostResponseSchema`, which the modules of the other
 * Components kinds name; the procedures name `PostSchema` still.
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

/**
 * The statements an earlier wakusei wrote beside `declarations` that this one writes no more,
 * for a module of a single-file server to retire (`mergeProcedureFile`): the type a recursive
 * schema's annotation named, `type NodeType={…}`, whose place `type Node={…}` takes, named
 * after the key. Nothing else declares `NodeType`, so the merge would keep it as code of the
 * user's. The type named after the constant (`export type NodeSchema=…`) needs no entry: it
 * declares the name of the constant written again.
 */
export function makeRetiredSchemaStatements(
  declarations: readonly SchemaDeclaration[],
  lib: SchemaLib,
) {
  const adapter = makeAdapter(lib)
  return declarations.flatMap((declaration) => {
    const identifier = declaration.varName.replace(/Schema$/u, '')
    const { program } = parseSource(declaration.code)
    return program.body.flatMap((statement) => {
      const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
      if (node?.type !== 'TSTypeAliasDeclaration') return []
      const { name } = node.id
      // The type inferred from the constant, and Valibot's input type, are as they were.
      if (
        name === `${identifier}Input` ||
        textOf(declaration.code, statement) === adapter.renderTypeInfer(declaration.varName, name)
      ) {
        return []
      }
      const references = descendantsWhere(
        node,
        (candidate): candidate is Node & { readonly type: 'Identifier' } =>
          candidate.type === 'Identifier' && candidate.name === name,
      )
      // `type Node={"children"?:(Node)[]}` as it was: `type NodeType={"children"?:(NodeType)[]}`.
      return [
        references
          .toSorted((a, b) => b.start - a.start)
          .reduce(
            (text, reference) =>
              `${text.slice(0, reference.start - node.start)}${identifier}Type${text.slice(reference.end - node.start)}`,
            textOf(declaration.code, node),
          ),
      ]
    })
  })
}

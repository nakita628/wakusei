import type { ImportDeclaration, Node, ObjectExpression } from 'oxc-parser'

import { descendantsWhere, parseSource, textOf } from '../helper/syntax.js'

/** A named import the client file needs: `import { name } from 'source'`, or `import type`. */
type ClientImport = {
  readonly source: string
  readonly name: string
  readonly type?: boolean
  /** The source follows the config, so an import of `name` from elsewhere is moved to it. */
  readonly pinned?: boolean
}

/** What the config decides of the client file; everything else in it is the user's. */
export type ClientParts = {
  readonly imports: readonly ClientImport[]
  /** Options of the link the config sets (`origin`, `fetch`), each as source text. */
  readonly options: readonly { readonly key: string; readonly value: string }[]
  /** `export const orpc = createTanstackQueryUtils(client)`. */
  readonly tanstackQuery: boolean
}

type Edit = { readonly start: number; readonly end: number; readonly text: string }

const ORPC_STATEMENT = 'export const orpc=createTanstackQueryUtils(client)'

function importLine(entry: ClientImport) {
  return `import ${entry.type === true ? 'type ' : ''}{${entry.name}} from '${entry.source}'`
}

/** The client module as the generator writes it when there is no file to keep. */
export function makeClientFile(parts: ClientParts) {
  const options =
    parts.options.length === 0
      ? ''
      : `,{${parts.options.map((option) => `${option.key}:${option.value}`).join(',')}}`
  return [
    parts.imports.map(importLine).join('\n'),
    // OpenAPILink carries every value as JSON, so the outputs are typed as what JSON gives
    // back (a `Date` as a string), as the oRPC guide types such a client.
    `export const client:JsonifiedClient<RouterContractClient<typeof contract>>=createORPCClient(new OpenAPILink(contract${options}))`,
    ...(parts.tanstackQuery ? [ORPC_STATEMENT] : []),
  ].join('\n\n')
}

/** The top-level statement that declares `name`, exported or not. */
function declarationOf(body: readonly Node[], name: string) {
  return body.find((statement) => {
    const declaration =
      statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
    return (
      declaration?.type === 'VariableDeclaration' &&
      declaration.declarations.some(
        (declarator) => declarator.id.type === 'Identifier' && declarator.id.name === name,
      )
    )
  })
}

function propertyName(key: Node) {
  if (key.type === 'Identifier') return key.name
  return key.type === 'Literal' && typeof key.value === 'string' ? key.value : undefined
}

/**
 * The edits that give the options of the link what the config sets: the value of a property
 * that is there is replaced, a missing one is written first, and the properties the config
 * does not set stay as they are.
 */
function optionEdits(code: string, link: Link, options: ClientParts['options']): readonly Edit[] {
  if (options.length === 0) return []
  const [contract, argument] = link.arguments
  const written = (missing: ClientParts['options']) =>
    missing.map((option) => `${option.key}:${option.value}`).join(',')
  if (contract === undefined) return []
  if (argument === undefined) {
    return [{ start: contract.end, end: contract.end, text: `,{${written(options)}}` }]
  }
  // Options built elsewhere (`new OpenAPILink(contract, options)`) are the user's to set.
  if (argument.type !== 'ObjectExpression') return []
  const object: ObjectExpression = argument
  const present = new Map(
    object.properties.flatMap((property) => {
      if (property.type !== 'Property' || property.computed) return []
      const name = propertyName(property.key)
      return name === undefined ? [] : [[name, property] as const]
    }),
  )
  const replaced = options.flatMap((option) => {
    const property = present.get(option.key)
    if (property === undefined || textOf(code, property.value) === option.value) return []
    // A shorthand or a method has no value of its own to replace: the property is rewritten.
    return property.shorthand || property.method
      ? [{ start: property.start, end: property.end, text: `${option.key}:${option.value}` }]
      : [{ start: property.value.start, end: property.value.end, text: option.value }]
  })
  const missing = options.filter((option) => !present.has(option.key))
  if (missing.length === 0) return replaced
  const at = object.start + 1
  const separator = object.properties.length > 0 ? ',' : ''
  return [...replaced, { start: at, end: at, text: `${written(missing)}${separator}` }]
}

/**
 * The edits that make the file import what `parts` needs. A name that is bound already is
 * left where it is (moved to its source when that is `pinned`); a missing one joins the
 * named import of its source, or comes as a line of its own.
 */
function importEdits(code: string, body: readonly Node[], imports: readonly ClientImport[]) {
  const declarations = body.filter(
    (statement): statement is ImportDeclaration => statement.type === 'ImportDeclaration',
  )
  // An edit, the line of a missing import, or nothing for a name that is where it belongs.
  const found = imports.map((entry) => {
    const binding = declarations.find((declaration) =>
      declaration.specifiers.some((specifier) => specifier.local.name === entry.name),
    )
    if (binding !== undefined) {
      return entry.pinned === true && binding.source.value !== entry.source
        ? { start: binding.source.start, end: binding.source.end, text: `'${entry.source}'` }
        : undefined
    }
    const host = declarations.find(
      (declaration) =>
        declaration.source.value === entry.source &&
        (declaration.importKind === 'type') === (entry.type === true) &&
        declaration.specifiers.some((specifier) => specifier.type === 'ImportSpecifier'),
    )
    const first = host?.specifiers.find((specifier) => specifier.type === 'ImportSpecifier')
    return first === undefined
      ? importLine(entry)
      : { start: first.start, end: first.start, text: `${entry.name},` }
  })
  const edits: readonly Edit[] = found.filter((item) => typeof item === 'object')
  const lines = found.filter((item) => typeof item === 'string')
  if (lines.length === 0) return edits
  // After the last import, so that a comment at the head of the file stays at its head.
  const at = declarations.at(-1)?.end ?? 0
  return [
    ...edits,
    { start: at, end: at, text: at === 0 ? `${lines.join('\n')}\n` : `\n${lines.join('\n')}` },
  ]
}

/**
 * The edits that add or remove `orpc`: it is exported when the config asks for it, and what
 * the generator wrote for it is taken out when it no longer does.
 */
function tanstackQueryEdits(code: string, body: readonly Node[], wanted: boolean): readonly Edit[] {
  const statement = declarationOf(body, 'orpc')
  if (wanted) {
    return statement === undefined
      ? [{ start: code.length, end: code.length, text: `\n\n${ORPC_STATEMENT}\n` }]
      : []
  }
  const generated =
    statement !== undefined &&
    descendantsWhere(
      statement,
      (node): node is Node =>
        node.type === 'CallExpression' &&
        node.callee.type === 'Identifier' &&
        node.callee.name === 'createTanstackQueryUtils',
    ).length > 0
  if (!generated) return []
  const unused = body.filter(
    (candidate) =>
      candidate.type === 'ImportDeclaration' &&
      candidate.specifiers.length === 1 &&
      candidate.specifiers[0]?.local.name === 'createTanstackQueryUtils',
  )
  return [statement, ...unused].map((node) => ({ start: node.start, end: node.end, text: '' }))
}

type Link = Node & { readonly type: 'NewExpression' }

/** Every `new OpenAPILink(...)` in `node`, in the order they are written. */
function linksIn(node: Node) {
  return descendantsWhere(
    node,
    (candidate): candidate is Link =>
      candidate.type === 'NewExpression' &&
      candidate.callee.type === 'Identifier' &&
      candidate.callee.name === 'OpenAPILink',
  )
}

/** What the top-level variable `name` is initialized with, exported or not. */
function initializerOf(body: readonly Node[], name: string) {
  return body
    .flatMap((statement) => {
      const declaration =
        statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
      return declaration?.type === 'VariableDeclaration' ? declaration.declarations : []
    })
    .find((declarator) => declarator.id.type === 'Identifier' && declarator.id.name === name)?.init
}

/**
 * The links `client` is built from: the ones written in its initializer, else the ones in the
 * initializer of each top-level variable it names (`const link = new OpenAPILink(...)`, then
 * `createORPCClient(link)`). A link of another client of the file is none of them.
 */
function clientLinks(body: readonly Node[]) {
  const initializer = initializerOf(body, 'client')
  if (initializer === undefined || initializer === null) return []
  const written = linksIn(initializer)
  if (written.length > 0) return written
  const names = new Set(
    descendantsWhere(
      initializer,
      (node): node is Node & { readonly type: 'Identifier' } => node.type === 'Identifier',
    ).map((identifier) => identifier.name),
  )
  return [...names].flatMap((name) => {
    const named = initializerOf(body, name)
    return named === undefined || named === null ? [] : linksIn(named)
  })
}

/** The client file brought up to the config, else why it cannot be. */
type MergedClient = { readonly code: string } | { readonly problem: string }

/**
 * Brings an existing client file up to the config while keeping what the user wrote in it:
 * the other options of the link (`headers`, `interceptors`, `plugins`, …), a client context,
 * the type of the client, their own imports and statements. Only what `parts` decides is
 * written: the imports it needs, the options it sets, and whether `orpc` is exported.
 *
 * The options are those of the link `client` is built from (see {@link clientLinks}), else of
 * the one link of the file. A file with another link beside it (of a second client, say)
 * keeps that one as it is, and a file where no one link is that of `client` is a `problem`:
 * the options of the config would be written into a link of the user's.
 *
 * A file that does not parse is returned as it is, as a handler file is. One without a
 * link or the client is not the generator's file any more, and is written anew.
 */
export function mergeClientFile(existing: string, parts: ClientParts): MergedClient {
  const { program, errors } = parseSource(existing)
  if (errors.length > 0) return { code: existing }
  const all = linksIn(program)
  if (all.length === 0 || declarationOf(program.body, 'client') === undefined) {
    return { code: makeClientFile(parts) }
  }
  const named = clientLinks(program.body)
  const [link, ...others] = named.length === 0 ? all : named
  if (link === undefined || others.length > 0) {
    return {
      problem: `it has ${all.length} OpenAPILink, and ${named.length === 0 ? 'none' : `${named.length}`} of them can be read as the link of \`client\`: build the link in the declaration of \`client\`, or in a const of its own that the declaration names`,
    }
  }
  const edits = [
    ...importEdits(existing, program.body, parts.imports),
    ...optionEdits(existing, link, parts.options),
    ...tanstackQueryEdits(existing, program.body, parts.tanstackQuery),
  ]
  // Applied from the end, so that an edit does not move the positions of those before it.
  return {
    code: edits
      .toSorted((a, b) => b.start - a.start)
      .reduce(
        (code, edit) => `${code.slice(0, edit.start)}${edit.text}${code.slice(edit.end)}`,
        existing,
      ),
  }
}

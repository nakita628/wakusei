import type {
  ComponentAdapter,
  ComponentCodeOptions,
  ComponentDeclaration,
  Components,
} from 'oas-truth'
import {
  makeCallbacksDeclarations,
  makeExamplesDeclarations,
  makeHeadersDeclarations,
  makeLinksDeclarations,
  makeMediaTypesDeclarations,
  makeParametersDeclarations,
  makePathItemsDeclarations,
  makeRequestBodiesDeclarations,
  makeResponsesDeclarations,
  makeSchemaIdentifiers,
  makeSecuritySchemesDeclarations,
} from 'oas-truth'

/** The Components kinds besides `schemas`, in the order an aggregate module lists them. */
export const COMPONENT_KINDS = [
  'responses',
  'parameters',
  'headers',
  'examples',
  'requestBodies',
  'securitySchemes',
  'links',
  'callbacks',
  'pathItems',
  'mediaTypes',
] as const

export type ComponentKind = (typeof COMPONENT_KINDS)[number]

const BUILDERS: {
  readonly [K in ComponentKind]: (
    components: Components,
    adapter: ComponentAdapter,
    options: ComponentCodeOptions,
  ) => readonly ComponentDeclaration[]
} = {
  responses: (components, adapter, options) =>
    makeResponsesDeclarations(components, adapter, options),
  parameters: (components, adapter, options) =>
    makeParametersDeclarations(components, adapter, options),
  headers: (components, adapter, options) => makeHeadersDeclarations(components, adapter, options),
  examples: (components, _, options) => makeExamplesDeclarations(components, options),
  requestBodies: (components, adapter, options) =>
    makeRequestBodiesDeclarations(components, adapter, options),
  securitySchemes: (components, _, options) => makeSecuritySchemesDeclarations(components, options),
  links: (components, _, options) => makeLinksDeclarations(components, options),
  callbacks: (components, adapter, options) =>
    makeCallbacksDeclarations(components, adapter, options),
  pathItems: (components, adapter, options) =>
    makePathItemsDeclarations(components, adapter, options),
  mediaTypes: (components, adapter, options) =>
    makeMediaTypesDeclarations(components, adapter, options),
}

/**
 * The declarations of one Components kind through oas-truth's builders, without imports
 * (the caller derives them from what the code references). `$ref`s to a schema resolve
 * through the collision map, so they name the declared identifier. Empty when the document
 * declares none.
 */
export function makeComponentDeclarations(
  kind: ComponentKind,
  components: Components,
  adapter: ComponentAdapter,
  options: {
    /** `as const` on the generated objects. */
    readonly readonly: boolean
    /** `export type` next to each parameter / header / media type schema. */
    readonly exportTypes: boolean
  },
) {
  return BUILDERS[kind](components, adapter, {
    ...options,
    identifiers: makeSchemaIdentifiers(components.schemas ?? {}),
  })
}

/** The joined source of {@link makeComponentDeclarations}, empty when the document declares none. */
export function makeComponentCode(
  kind: ComponentKind,
  components: Components,
  adapter: ComponentAdapter,
  options: {
    /** `as const` on the generated objects. */
    readonly readonly: boolean
    /** `export type` next to each parameter / header / media type schema. */
    readonly exportTypes: boolean
  },
) {
  return makeComponentDeclarations(kind, components, adapter, options)
    .map((declaration) => declaration.code)
    .join('\n\n')
}

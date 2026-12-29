import * as v from 'valibot'

export type Node = { children?: Node[] | undefined }

export const NodeSchema: v.GenericSchema<Node> = v.object({
  children: v.exactOptional(v.array(v.lazy(() => NodeSchema))),
})

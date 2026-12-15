import * as v from 'valibot'

type NodeType = { children?: NodeType[] | undefined }

export const NodeSchema: v.GenericSchema<NodeType> = v.object({
  children: v.exactOptional(v.array(v.lazy(() => NodeSchema))),
})

export type NodeSchema = v.InferOutput<typeof NodeSchema>

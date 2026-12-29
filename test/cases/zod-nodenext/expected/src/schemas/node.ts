import * as z from 'zod'

export type Node = { children?: Node[] }

export const NodeSchema: z.ZodType<Node> = z.object({
  children: z.array(z.lazy(() => NodeSchema)).exactOptional(),
})

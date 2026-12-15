import * as v from 'valibot'

export const User2Schema = v.object({ id: v.string() })

export type User2Schema = v.InferOutput<typeof User2Schema>

import * as v from 'valibot'

export const UserSchema = v.object({ login: v.exactOptional(v.string()) })

export type User = v.InferOutput<typeof UserSchema>

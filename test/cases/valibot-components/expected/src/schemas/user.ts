import * as v from 'valibot'

export const UserSchema = v.object({ login: v.exactOptional(v.string()) })

export type UserSchema = v.InferOutput<typeof UserSchema>

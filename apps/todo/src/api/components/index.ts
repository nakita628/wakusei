import * as z from 'zod'

export const TodoIdSchema = z.string().brand<'TodoId'>()

export type TodoIdSchema = z.infer<typeof TodoIdSchema>

export const TodoSchema = z
  .object({
    id: TodoIdSchema,
    title: z.string(),
    completed: z.boolean(),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .meta({ description: 'A todo, as it travels.' })

export type TodoSchema = z.infer<typeof TodoSchema>

export const CreateTodoRequestSchema = z.object({
  title: z
    .string()
    .min(1)
    .check((ctx) => {
      if ([...ctx.value].length > 200)
        ctx.issues.push({
          code: 'too_big',
          maximum: 200,
          origin: 'string',
          inclusive: true,
          input: ctx.value,
        })
    }),
})

export type CreateTodoRequestSchema = z.infer<typeof CreateTodoRequestSchema>

export const UpdateTodoRequestSchema = z
  .object({
    title: z
      .string()
      .min(1)
      .check((ctx) => {
        if ([...ctx.value].length > 200)
          ctx.issues.push({
            code: 'too_big',
            maximum: 200,
            origin: 'string',
            inclusive: true,
            input: ctx.value,
          })
      })
      .exactOptional(),
    completed: z.boolean().exactOptional(),
  })
  .meta({ description: 'A partial update: only the members that are present change.' })

export type UpdateTodoRequestSchema = z.infer<typeof UpdateTodoRequestSchema>

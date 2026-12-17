import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const TodoSchema = z.object({ id: z.string(), title: z.string(), done: z.boolean() })

export type TodoSchema = z.infer<typeof TodoSchema>

export const contract = {
  getTodos: oc
    .meta(openapi({ method: 'GET', path: '/todos', successDescription: 'All todos' }))
    .output(z.array(TodoSchema)),
  postTodos: oc
    .meta(openapi({ method: 'POST', path: '/todos', successDescription: 'The created todo' }))
    .input(z.object({ title: z.string().min(1) }))
    .output(TodoSchema),
  deleteTodosId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/todos/{id}',
        successStatus: 204,
        successDescription: 'Deleted',
      }),
    )
    .input(z.object({ id: z.string() })),
  patchTodosId: oc
    .meta(openapi({ method: 'PATCH', path: '/todos/{id}', successDescription: 'The updated todo' }))
    .input(z.object({ id: z.string(), done: z.boolean() }))
    .output(TodoSchema)
    .errors({ NOT_FOUND: { message: 'No such todo' } }),
} as const

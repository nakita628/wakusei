import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

import { CreateTodoRequestSchema, TodoIdSchema, TodoSchema } from '@/api/components'

export const contract = {
  getTodos: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/api/todos',
        tags: ['todos'],
        description: 'Every todo, newest first.',
        successDescription: 'The request has succeeded.',
      }),
    )
    .output(z.array(TodoSchema)),
  postTodos: oc
    .meta(
      openapi({
        method: 'POST',
        path: '/api/todos',
        tags: ['todos'],
        successStatus: 201,
        successDescription:
          'The request has succeeded and a new resource has been created as a result.',
      }),
    )
    .input(CreateTodoRequestSchema)
    .output(TodoSchema),
  getTodosTodoId: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/api/todos/{todoId}',
        tags: ['todos'],
        description: 'One todo; 404 when there is none.',
        successDescription: 'The request has succeeded.',
      }),
    )
    .input(z.object({ todoId: TodoIdSchema }))
    .output(TodoSchema),
  deleteTodosTodoId: oc
    .meta(
      openapi({
        method: 'DELETE',
        path: '/api/todos/{todoId}',
        tags: ['todos'],
        description: '404 when there is none.',
        successStatus: 204,
        successDescription:
          'There is no content to send for this request, but the headers may be useful. ',
      }),
    )
    .input(z.object({ todoId: TodoIdSchema })),
  patchTodosTodoId: oc
    .meta(
      openapi({
        method: 'PATCH',
        path: '/api/todos/{todoId}',
        tags: ['todos'],
        description: '404 when there is none.',
        successDescription: 'The request has succeeded.',
      }),
    )
    .input(
      z.object({
        todoId: TodoIdSchema,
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
      }),
    )
    .output(TodoSchema),
} as const

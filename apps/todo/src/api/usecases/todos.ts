import { Effect } from 'effect'
import * as z from 'zod'

import { NotFoundError } from '@/api/errors'
import * as TodoService from '@/api/services'

export function readTodos() {
  return Effect.gen(function* () {
    return yield* TodoService.readTodos()
  })
}

const ReadTodoInput = z.object({ todoId: z.string().brand<'TodoId'>() }).readonly()

export function readTodo(input: z.infer<typeof ReadTodoInput>) {
  return Effect.gen(function* () {
    const todo = yield* TodoService.readTodo({ todoId: input.todoId })
    if (todo === undefined) {
      return yield* Effect.fail(new NotFoundError({ message: 'Todo not found' }))
    }
    return todo
  })
}

const CreateTodoInput = z.object({ title: z.string() }).readonly()

export function createTodo(input: z.infer<typeof CreateTodoInput>) {
  return Effect.gen(function* () {
    return yield* TodoService.createTodo({ title: input.title })
  })
}

const UpdateTodoInput = z
  .object({
    todoId: z.string().brand<'TodoId'>(),
    title: z.string().exactOptional(),
    completed: z.boolean().exactOptional(),
  })
  .readonly()

export function updateTodo(input: z.infer<typeof UpdateTodoInput>) {
  return Effect.gen(function* () {
    const { todoId, ...values } = input
    const todo = yield* TodoService.updateTodo({ todoId, ...values })
    if (todo === undefined) {
      return yield* Effect.fail(new NotFoundError({ message: 'Todo not found' }))
    }
    return todo
  })
}

const DeleteTodoInput = z.object({ todoId: z.string().brand<'TodoId'>() }).readonly()

export function deleteTodo(input: z.infer<typeof DeleteTodoInput>) {
  return Effect.gen(function* () {
    const deleted = yield* TodoService.deleteTodo({ todoId: input.todoId })
    if (deleted === undefined) {
      return yield* Effect.fail(new NotFoundError({ message: 'Todo not found' }))
    }
  })
}

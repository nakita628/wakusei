import { ORPCError } from '@orpc/client'
import { implement } from '@orpc/server'
import { Cause, Effect } from 'effect'

import * as TodoUseCase from '@/api/usecases'

import { contract } from '../../contract'

const os = implement(contract)

export const getTodos = os.getTodos.handler(async ({ input }) => {
  return Effect.runPromise(
    TodoUseCase.readTodos().pipe(
      Effect.map((todos) =>
        todos.map((todo) => ({
          ...todo,
          createdAt: todo.createdAt.toISOString(),
          updatedAt: todo.updatedAt.toISOString(),
        })),
      ),
      Effect.catchTags({
        DatabaseError: (error) =>
          Effect.logError('database error', Cause.fail(error)).pipe(
            Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
          ),
      }),
    ),
  )
})

export const postTodos = os.postTodos.handler(async ({ input }) => {
  return Effect.runPromise(
    TodoUseCase.createTodo({ title: input.title }).pipe(
      Effect.map((todo) => ({
        ...todo,
        createdAt: todo.createdAt.toISOString(),
        updatedAt: todo.updatedAt.toISOString(),
      })),
      Effect.catchTags({
        DatabaseError: (error) =>
          Effect.logError('database error', Cause.fail(error)).pipe(
            Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
          ),
      }),
    ),
  )
})

export const getTodosTodoId = os.getTodosTodoId.handler(async ({ input }) => {
  return Effect.runPromise(
    TodoUseCase.readTodo({ todoId: input.todoId }).pipe(
      Effect.map((todo) => ({
        ...todo,
        createdAt: todo.createdAt.toISOString(),
        updatedAt: todo.updatedAt.toISOString(),
      })),
      Effect.catchTags({
        NotFoundError: (error) =>
          Effect.fail(new ORPCError('NOT_FOUND', { message: error.message })),
        DatabaseError: (error) =>
          Effect.logError('database error', Cause.fail(error)).pipe(
            Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
          ),
      }),
    ),
  )
})

export const deleteTodosTodoId = os.deleteTodosTodoId.handler(async ({ input }) => {
  return Effect.runPromise(
    TodoUseCase.deleteTodo({ todoId: input.todoId }).pipe(
      Effect.catchTags({
        NotFoundError: (error) =>
          Effect.fail(new ORPCError('NOT_FOUND', { message: error.message })),
        DatabaseError: (error) =>
          Effect.logError('database error', Cause.fail(error)).pipe(
            Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
          ),
      }),
    ),
  )
})

export const patchTodosTodoId = os.patchTodosTodoId.handler(async ({ input }) => {
  return Effect.runPromise(
    TodoUseCase.updateTodo(input).pipe(
      Effect.map((todo) => ({
        ...todo,
        createdAt: todo.createdAt.toISOString(),
        updatedAt: todo.updatedAt.toISOString(),
      })),
      Effect.catchTags({
        NotFoundError: (error) =>
          Effect.fail(new ORPCError('NOT_FOUND', { message: error.message })),
        DatabaseError: (error) =>
          Effect.logError('database error', Cause.fail(error)).pipe(
            Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
          ),
      }),
    ),
  )
})

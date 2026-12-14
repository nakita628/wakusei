import { ORPCError } from '@orpc/client'
import { implement } from '@orpc/server'
import { Cause, Effect, Match } from 'effect'

import * as TodoUseCase from '@/api/usecases'

import { contract } from '../../contract'

const os = implement(contract)

export const getTodos = os.getTodos.handler(async ({ input }) => {
  return Effect.runPromise(
    Effect.matchEffect(TodoUseCase.readTodos(), {
      onSuccess: (todos) =>
        Effect.succeed(
          todos.map((todo) => ({
            ...todo,
            createdAt: todo.createdAt.toISOString(),
            updatedAt: todo.updatedAt.toISOString(),
          })),
        ),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('DatabaseError', (error) =>
            Effect.logError('database error', Cause.fail(error)).pipe(
              Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
            ),
          ),
          Match.exhaustive,
        ),
    }),
  )
})

export const postTodos = os.postTodos.handler(async ({ input }) => {
  return Effect.runPromise(
    Effect.matchEffect(TodoUseCase.createTodo({ title: input.title }), {
      onSuccess: (todo) =>
        Effect.succeed({
          ...todo,
          createdAt: todo.createdAt.toISOString(),
          updatedAt: todo.updatedAt.toISOString(),
        }),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('DatabaseError', (error) =>
            Effect.logError('database error', Cause.fail(error)).pipe(
              Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
            ),
          ),
          Match.exhaustive,
        ),
    }),
  )
})

export const getTodosTodoId = os.getTodosTodoId.handler(async ({ input }) => {
  return Effect.runPromise(
    Effect.matchEffect(TodoUseCase.readTodo({ todoId: input.todoId }), {
      onSuccess: (todo) =>
        Effect.succeed({
          ...todo,
          createdAt: todo.createdAt.toISOString(),
          updatedAt: todo.updatedAt.toISOString(),
        }),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('NotFoundError', (error) =>
            Effect.fail(new ORPCError('NOT_FOUND', { message: error.message })),
          ),
          Match.tag('DatabaseError', (error) =>
            Effect.logError('database error', Cause.fail(error)).pipe(
              Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
            ),
          ),
          Match.exhaustive,
        ),
    }),
  )
})

export const deleteTodosTodoId = os.deleteTodosTodoId.handler(async ({ input }) => {
  return Effect.runPromise(
    Effect.matchEffect(TodoUseCase.deleteTodo({ todoId: input.todoId }), {
      onSuccess: () => Effect.void,
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('NotFoundError', (error) =>
            Effect.fail(new ORPCError('NOT_FOUND', { message: error.message })),
          ),
          Match.tag('DatabaseError', (error) =>
            Effect.logError('database error', Cause.fail(error)).pipe(
              Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
            ),
          ),
          Match.exhaustive,
        ),
    }),
  )
})

export const patchTodosTodoId = os.patchTodosTodoId.handler(async ({ input }) => {
  return Effect.runPromise(
    Effect.matchEffect(TodoUseCase.updateTodo(input), {
      onSuccess: (todo) =>
        Effect.succeed({
          ...todo,
          createdAt: todo.createdAt.toISOString(),
          updatedAt: todo.updatedAt.toISOString(),
        }),
      onFailure: (error) =>
        Match.value(error).pipe(
          Match.tag('NotFoundError', (error) =>
            Effect.fail(new ORPCError('NOT_FOUND', { message: error.message })),
          ),
          Match.tag('DatabaseError', (error) =>
            Effect.logError('database error', Cause.fail(error)).pipe(
              Effect.andThen(Effect.fail(new ORPCError('SERVICE_UNAVAILABLE'))),
            ),
          ),
          Match.exhaustive,
        ),
    }),
  )
})

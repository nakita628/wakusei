import { desc, eq } from 'drizzle-orm'
import { Effect } from 'effect'
import * as z from 'zod'

import { DatabaseError } from '@/api/errors'
import { db } from '@/api/infra'
import { todos } from '@/db'

export function readTodos() {
  return Effect.tryPromise({
    try: () => db.select().from(todos).orderBy(desc(todos.createdAt), desc(todos.id)).all(),
    catch: (cause) => new DatabaseError({ cause }),
  })
}

const ReadTodoInput = z.object({ todoId: z.string().brand<'TodoId'>() }).readonly()

export function readTodo(input: z.infer<typeof ReadTodoInput>) {
  return Effect.tryPromise({
    try: () => db.select().from(todos).where(eq(todos.id, input.todoId)).get(),
    catch: (cause) => new DatabaseError({ cause }),
  })
}

const CreateTodoInput = z.object({ title: z.string() }).readonly()

export function createTodo(input: z.infer<typeof CreateTodoInput>) {
  return Effect.tryPromise({
    try: () => db.insert(todos).values({ title: input.title }).returning().get(),
    catch: (cause) => new DatabaseError({ cause }),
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
  return Effect.tryPromise({
    try: () => {
      const { todoId, ...values } = input
      return db
        .update(todos)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(todos.id, todoId))
        .returning()
        .get()
    },
    catch: (cause) => new DatabaseError({ cause }),
  })
}

const DeleteTodoInput = z.object({ todoId: z.string().brand<'TodoId'>() }).readonly()

export function deleteTodo(input: z.infer<typeof DeleteTodoInput>) {
  return Effect.tryPromise({
    try: () => db.delete(todos).where(eq(todos.id, input.todoId)).returning({ id: todos.id }).get(),
    catch: (cause) => new DatabaseError({ cause }),
  })
}

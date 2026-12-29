import { ORPCError } from '@orpc/server'

import type { Todo } from './components'

export const todos = new Map<string, Todo>()

export function getTodo(id: string) {
  const todo = todos.get(id)
  if (!todo) throw new ORPCError('NOT_FOUND')
  return todo
}

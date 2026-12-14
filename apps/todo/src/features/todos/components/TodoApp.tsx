import { useSuspenseQuery } from '@tanstack/react-query'

import { CreateTodoForm } from '@/features/todos/components/CreateTodoForm'
import { TodoItem } from '@/features/todos/components/TodoItem'
import { orpc } from '@/lib/client'

export function TodoApp() {
  const { data: todos } = useSuspenseQuery(orpc.getTodos.queryOptions())
  const remaining = todos.filter((todo) => !todo.completed).length
  const done = todos.length - remaining

  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">Todo</h1>
        <p className="mt-1 text-sm text-slate-500">One thing at a time.</p>
      </header>

      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5 sm:p-8">
        <CreateTodoForm />

        {todos.length === 0 ? (
          <div className="py-14 text-center">
            <p className="font-medium text-slate-500">No todos yet</p>
            <p className="mt-1 text-sm text-slate-400">Add the first one with the form above</p>
          </div>
        ) : (
          <>
            <ul className="mt-6 divide-y divide-slate-100">
              {todos.map((todo) => (
                <TodoItem key={todo.id} todo={todo} />
              ))}
            </ul>

            <footer className="mt-6 flex items-center justify-between gap-4 text-sm text-slate-500">
              <span>
                {remaining} left of {todos.length}
              </span>
              <div
                className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-100"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                  style={{ width: `${(done / todos.length) * 100}%` }}
                />
              </div>
            </footer>
          </>
        )}
      </div>
    </main>
  )
}

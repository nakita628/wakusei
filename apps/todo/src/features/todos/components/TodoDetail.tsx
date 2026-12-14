import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import toast from 'react-hot-toast'

import { Button } from '@/components/ui/Button'
import { orpc } from '@/lib/client'

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })

export function TodoDetail({ todoId }: { todoId: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const { data: todo } = useSuspenseQuery(orpc.getTodosTodoId.queryOptions({ input: { todoId } }))
  const patch = useMutation(
    orpc.patchTodosTodoId.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.key() }),
      onError: () => toast.error('Could not update the todo'),
    }),
  )
  const del = useMutation(
    orpc.deleteTodosTodoId.mutationOptions({
      // The list is all that is left to refetch: this todo is gone.
      onSuccess: async () => {
        await navigate({ to: '/' })
        queryClient.removeQueries({ queryKey: orpc.getTodosTodoId.key({ input: { todoId } }) })
        await queryClient.invalidateQueries({ queryKey: orpc.getTodos.key() })
      },
      onError: () => toast.error('Could not delete the todo'),
    }),
  )

  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 transition-colors hover:text-indigo-600"
      >
        ← Back to the list
      </Link>

      <article className="mt-4 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-900/5 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <h1
            className={`text-2xl font-bold tracking-tight break-words ${
              todo.completed ? 'text-slate-400 line-through' : 'text-slate-900'
            }`}
          >
            {todo.title}
          </h1>
          <span
            className={`mt-1 inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
              todo.completed
                ? 'bg-emerald-50 text-emerald-600 ring-emerald-500/20'
                : 'bg-amber-50 text-amber-600 ring-amber-500/20'
            }`}
          >
            {todo.completed ? 'Done' : 'Open'}
          </span>
        </div>

        <dl className="mt-8 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Created</dt>
            <dd className="mt-1 font-medium text-slate-700">{formatDateTime(todo.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Updated</dt>
            <dd className="mt-1 font-medium text-slate-700">{formatDateTime(todo.updatedAt)}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">ID</dt>
            <dd className="mt-1 font-mono text-xs text-slate-500">{todo.id}</dd>
          </div>
        </dl>

        <div className="mt-8 flex items-center gap-2 border-t border-slate-100 pt-6">
          <Button
            onClick={() => patch.mutate({ todoId: todo.id, completed: !todo.completed })}
            disabled={patch.isPending}
          >
            {todo.completed ? 'Mark as open' : 'Mark as done'}
          </Button>
          <Button
            variant="danger"
            onClick={() => del.mutate({ todoId: todo.id })}
            disabled={del.isPending}
          >
            Delete
          </Button>
        </div>
      </article>
    </main>
  )
}

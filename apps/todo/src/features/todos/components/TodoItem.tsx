import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import toast from 'react-hot-toast'

import type { TodoSchema } from '@/api/components'
import { Button } from '@/components/ui/Button'
import { orpc } from '@/lib/client'

export function TodoItem({ todo }: { todo: TodoSchema }) {
  const queryClient = useQueryClient()
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: orpc.key() })
  const patch = useMutation(
    orpc.patchTodosTodoId.mutationOptions({
      onSuccess,
      onError: () => toast.error('Could not update the todo'),
    }),
  )
  const del = useMutation(
    orpc.deleteTodosTodoId.mutationOptions({
      onSuccess,
      onError: () => toast.error('Could not delete the todo'),
    }),
  )

  return (
    <li className="flex items-center gap-3 py-3">
      <input
        type="checkbox"
        checked={todo.completed}
        onChange={() => patch.mutate({ todoId: todo.id, completed: !todo.completed })}
        disabled={patch.isPending}
        aria-label={`Mark “${todo.title}” as ${todo.completed ? 'open' : 'done'}`}
        className="size-5 shrink-0 cursor-pointer accent-indigo-600"
      />
      <Link
        to="/todos/$todoId"
        params={{ todoId: todo.id }}
        className={`min-w-0 flex-1 truncate transition-colors hover:text-indigo-600 ${
          todo.completed ? 'text-slate-400 line-through' : 'text-slate-800'
        }`}
      >
        {todo.title}
      </Link>
      <Button
        variant="danger"
        size="sm"
        onClick={() => del.mutate({ todoId: todo.id })}
        disabled={del.isPending}
      >
        Delete
      </Button>
    </li>
  )
}

import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'

import { SubmitButton } from '@/components/ui/SubmitButton'
import { orpc } from '@/lib/client'

export function CreateTodoForm() {
  const queryClient = useQueryClient()
  const create = useMutation(
    orpc.postTodos.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.key() }),
    }),
  )

  const action = async (formData: FormData) => {
    const title = formData.get('title')
    if (typeof title !== 'string') return
    try {
      await create.mutateAsync({ title: title.trim() })
    } catch {
      toast.error('Could not add the todo')
    }
  }

  return (
    <form action={action} className="flex gap-2">
      <input
        name="title"
        type="text"
        placeholder="What needs doing?"
        required
        pattern=".*\S.*"
        maxLength={200}
        autoComplete="off"
        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-slate-900 transition-colors outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
      />
      <SubmitButton pendingText="Adding…">Add</SubmitButton>
    </form>
  )
}

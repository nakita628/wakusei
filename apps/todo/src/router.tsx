import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
} from '@tanstack/react-router'

import { TodoApp } from '@/features/todos/components/TodoApp'
import { TodoDetail } from '@/features/todos/components/TodoDetail'
import { orpc } from '@/lib/client'

function Pending() {
  return <div className="mx-auto max-w-xl px-4 py-16 text-center text-slate-400">Loading…</div>
}

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  loader: ({ context }) => context.queryClient.ensureQueryData(orpc.getTodos.queryOptions()),
  pendingComponent: Pending,
  errorComponent: () => (
    <div className="mx-auto max-w-xl px-4 py-16 text-center text-rose-500">
      Could not load the todos
    </div>
  ),
  component: TodoApp,
})

const todoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/todos/$todoId',
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(
      orpc.getTodosTodoId.queryOptions({ input: { todoId: params.todoId } }),
    ),
  pendingComponent: Pending,
  errorComponent: () => (
    <div className="mx-auto max-w-xl px-4 py-16 text-center">
      <p className="text-lg font-semibold text-slate-700">Todo not found</p>
      <p className="mt-2 text-sm text-slate-400">It was deleted, or the URL is wrong</p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-500"
      >
        ← Back to the list
      </Link>
    </div>
  ),
  component: function TodoRoute() {
    const { todoId } = todoRoute.useParams()
    return <TodoDetail todoId={todoId} />
  },
})

const routeTree = rootRoute.addChildren([indexRoute, todoRoute])

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient } })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}

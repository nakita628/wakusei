# Todo

[zod-openapi-hono-todo](https://github.com/nakita628/zod-openapi-hono-todo) on oRPC: wakusei writes the contract, the client and the handler stubs from `main.tsp`, and [hekireki](https://github.com/nakita628/hekireki) the Drizzle schema from `schema.prisma`.

One router, `src/api/handlers`, is served two ways:

| Script          | Entry                | How                                                     |
| --------------- | -------------------- | ------------------------------------------------------- |
| `pnpm dev:hono` | `src/server/hono.ts` | The [Hono adapter](https://orpc.dev/docs/adapters/hono) |
| `pnpm dev:pure` | `src/server/pure.ts` | oRPC alone, on `node:http`                              |

```bash
vp run wakusei#build   # once, at the repository root
cd apps/todo
pnpm migrate           # once: creates local.db
pnpm dev:hono          # or pnpm dev:pure: the API, on http://localhost:3000
pnpm dev               # the page; Vite hands /api to the API
```

`pnpm generate` runs wakusei and hekireki again; the handler bodies stay.

A handler calls a use case, a use case calls services, and a service runs the Drizzle queries. Each function declares its input, and a todo ID is branded (`x-brand` in `main.tsp`).

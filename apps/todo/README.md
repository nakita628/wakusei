# Todo

A todo app on what wakusei generates: one contract from `main.tsp`, served two ways, and a React page that calls it through the generated client. It follows [zod-openapi-hono-todo](https://github.com/nakita628/zod-openapi-hono-todo), with oRPC in the place of `@hono/zod-openapi`.

| Server          | Entry                | How the router is served                                                                          |
| --------------- | -------------------- | ------------------------------------------------------------------------------------------------- |
| `pnpm dev:hono` | `src/server/hono.ts` | The [Hono adapter](https://orpc.dev/docs/adapters/hono): a fetch `OpenAPIHandler` in a middleware |
| `pnpm dev:pure` | `src/server/pure.ts` | oRPC alone: the Node `OpenAPIHandler` on `node:http`                                              |

Both serve the same router, `src/api/handlers`, so the page does not know which one is up.

```bash
vp run wakusei#build   # once, at the repository root
cd apps/todo
pnpm dev:hono          # or pnpm dev:pure: the API, on http://localhost:3000
pnpm dev               # the page; Vite hands /api to the server
```

`PORT` moves the API, for the server and for the proxy of Vite alike. `DATABASE_URL` names another libSQL database than `file:local.db`.

## What is generated

`pnpm generate` rewrites all of it, and leaves the handler bodies as they are.

| File                                | Written by    | From               |
| ----------------------------------- | ------------- | ------------------ |
| `src/contract.ts`, `src/components` | wakusei       | `main.tsp`         |
| `src/client.ts`                     | wakusei       | the contract       |
| `src/api/handlers`                  | wakusei       | the contract       |
| `src/db/schema.ts`                  | [hekireki][h] | `schema.prisma`    |
| `migrations`                        | drizzle-kit   | the Drizzle schema |

[h]: https://github.com/nakita628/hekireki

The server applies `migrations` when it starts, so there is no step between cloning and running.

## Layers

A handler calls a use case, a use case calls services, and a service is the only thing that touches the database. Each function declares the input it takes, and a todo ID is branded (`x-brand` in `main.tsp`), so no other string passes for one.

| Layer    | Where              | What it does                                                                 |
| -------- | ------------------ | ---------------------------------------------------------------------------- |
| Handler  | `src/api/handlers` | Runs the use case, writes dates as ISO 8601, turns failures into `ORPCError` |
| Use case | `src/api/usecases` | A missing todo is a `NotFoundError`                                          |
| Service  | `src/api/services` | The Drizzle queries; what they throw is a `DatabaseError`                    |
| Infra    | `src/api/infra`    | The Drizzle database                                                         |

A `NotFoundError` answers 404 and a `DatabaseError` 503, in the error body of oRPC.

A handler file imports `ORPCError` from `@orpc/client`: the generator owns the `@orpc/server` import of the file and writes it again on every run.

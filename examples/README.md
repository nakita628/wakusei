# Examples

The same todo API from one `openapi.yaml`, in each generation mode.

| Example         | Mode                           | You write                                                                                                         |
| --------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `todo-server`   | `server`                       | The handler bodies in `src/handlers`, the store, the server                                                       |
| `todo-contract` | `contract` + template + client | The same; `src/lib/client.ts`, a client typed by the contract and its TanStack Query utils (`orpc`), is generated |
| `heyapi`        | Hey API `orpc` plugin          | Nothing: the same document through `@hey-api/openapi-ts`, to compare with `todo-contract/src/contract.ts`         |

```bash
vp run wakusei#build   # once, at the repository root
cd examples/todo-server
pnpm generate          # openapi.yaml → src/components, src/handlers (your bodies are kept)
pnpm dev               # http://localhost:3000
```

```bash
curl -X POST localhost:3000/todos -H 'content-type: application/json' -d '{"title":"Buy milk"}'
curl -X PATCH localhost:3000/todos/<id> -H 'content-type: application/json' -d '{"done":true}'
curl localhost:3000/todos
curl -X DELETE localhost:3000/todos/<id>
```

In `todo-contract`, run `pnpm client` while `pnpm dev` is up: `src/demo.ts` calls the API through the generated client.

Anything the handlers share goes in its own module (`src/db.ts`): the generator owns the `@orpc/*` and `zod` imports and every top-level statement in `src/handlers` other than the exported procedures.

`heyapi` reads `todo-contract/openapi.yaml`; `pnpm generate` there rewrites `src/orpc.gen.ts` and `src/zod.gen.ts`. It pins its own TypeScript 6, because `@hey-api/openapi-ts` calls the TypeScript compiler API that TypeScript 7 no longer ships.

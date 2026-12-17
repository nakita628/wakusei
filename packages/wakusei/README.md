# Wakusei

![Wakusei logo](https://raw.githubusercontent.com/nakita628/wakusei/refs/heads/main/assets/icon/wakusei.png)

```bash
npm install -D wakusei
```

## OpenAPI to oRPC Code Generator

**Wakusei** generates type-safe [oRPC](https://orpc.dev/) code from [OpenAPI](https://www.openapis.org/) / [TypeSpec](https://typespec.io/) specifications.

- OpenAPI schemas to validation schemas (`zod` | `valibot` | `arktype`)
- [oRPC](https://orpc.dev/) procedures with `@orpc/server` or `@orpc/contract`
- Handler stubs with merge (preserves `.use()` middleware, handler bodies, `.callable()`)
- A typed client of the contract over `OpenAPILink` (`client`, contract mode), with its TanStack Query utils (`client['tanstack-query']`)
- Vite plugin for automatic regeneration on spec changes

The generated code is written for oRPC 2 (`@orpc/*@beta`): the route of a procedure is `.meta(openapi({...}))`, with `openapi` from `@orpc/openapi`. A handler file written for oRPC 1 is merged into as any other: its `.route()` is regenerated as `.meta()`, and a `.use()` that stood before it stays there.

## Quick Start

Passing `-o <file>.ts` generates a single [`@orpc/contract`](https://orpc.dev/) file (**contract mode**). Omitting `-o` generates server handlers under `src/` (**server mode**). Everything else (`mode`, `template`, `components`, `pathAlias`, ...) lives in `wakusei.config.ts`.

```bash
npx wakusei openapi.yaml -o output.ts
```

### Contract Mode

input:

```yaml
openapi: 3.1.0
info:
  title: Wakusei API
  version: '1.0.0'
paths:
  /orpc:
    get:
      summary: Welcome
      description: Returns a welcome message from Wakusei.
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Message'
components:
  schemas:
    Message:
      type: object
      properties:
        message:
          type: string
      required:
        - message
```

output:

```ts
// output.ts
import { oc } from '@orpc/contract'
import { openapi } from '@orpc/openapi'
import * as z from 'zod'

export const MessageSchema = z.object({ message: z.string() })

export type MessageSchema = z.infer<typeof MessageSchema>

export const contract = {
  getOrpc: oc
    .meta(
      openapi({
        method: 'GET',
        path: '/orpc',
        summary: 'Welcome',
        description: 'Returns a welcome message from Wakusei.',
      }),
    )
    .output(MessageSchema),
} as const
```

Each procedure is written inline in the router, which ends with `as const`.

### Server Mode

```bash
npx wakusei openapi.yaml
```

output:

```ts
// src/components/index.ts
import * as z from 'zod'

export const MessageSchema = z.object({ message: z.string() })

export type MessageSchema = z.infer<typeof MessageSchema>
```

```ts
// src/handlers/orpc.ts
import { openapi } from '@orpc/openapi'
import { os, ORPCError } from '@orpc/server'

import { MessageSchema } from '../components'

export const getOrpc = os
  .meta(
    openapi({
      method: 'GET',
      path: '/orpc',
      summary: 'Welcome',
      description: 'Returns a welcome message from Wakusei.',
    }),
  )
  .output(MessageSchema)
  .handler(async () => {
    throw new ORPCError('NOT_IMPLEMENTED')
  })
```

```ts
// src/handlers/index.ts
export * from './orpc'
```

### Template

In contract mode, `template` adds handler stubs implementing the contract, one file per resource, and `src/index.ts` beside their directory, which holds the implementer they start from:

```ts
// wakusei.config.ts
import { defineConfig } from 'wakusei'

export default defineConfig({ input: 'openapi.yaml', mode: 'contract', template: {} })
```

output (beside `src/contract.ts`):

```ts
// src/index.ts
import { implement } from '@orpc/server'

import { contract } from './contract'

// The handler files import `os` from this module: load them here with `import()`, as a
// static import would run them before `os` is defined.
export const os = implement(contract)
```

```ts
// src/handlers/orpc.ts
import { ORPCError } from '@orpc/server'

import { os } from '..'

export const getOrpc = os.getOrpc.handler(async () => {
  throw new ORPCError('NOT_IMPLEMENTED')
})
```

```ts
// src/handlers/index.ts
export * from './orpc'
```

`src/index.ts` is written only when there is no such file, and from then on it is yours: write your own code beside `os`, such as a context (`implement(contract).$context<Context>()`), middleware or the server, and a run leaves the file as it is. The handler files import `os` from it as long as it exports one, a re-export included. One that exports no `os`, or does not parse, is left as it is too, and each handler file then has its own `const os = implement(contract)`, as before `src/index.ts` was written; export `os` from it to share one. A handler file that has the generator's own `const os = implement(contract)` imports the shared `os` once there is one. One whose `os` you changed (`.$context<Context>()`) keeps it. The file is the `index.ts` of the directory above `template.output`. It is written only inside `output` (the working directory for a single-file `output`), so stubs written to that directory itself have their own `os`.

The handler files import `os` from `src/index.ts`, so a server written there loads them with `import()` once `os` is defined. With a static `import * as handlers from './handlers'`, they would run first, and the server would stop at startup with `ReferenceError: Cannot access 'os' before initialization`, which the type check does not catch. An `await import()` at the top level of the module waits for the module itself and never ends.

```ts
// src/index.ts
import { createServer } from 'node:http'

import { OpenAPIHandler } from '@orpc/openapi/node'
import { implement } from '@orpc/server'

import { contract } from './contract'

// The handler files import `os` from this module: load them here with `import()`, as a
// static import would run them before `os` is defined.
export const os = implement(contract)

// The server starts when this file is run, not when a handler file imports it.
if (import.meta.main) {
  import('./handlers').then((handlers) => {
    const handler = new OpenAPIHandler(os.router(handlers))

    createServer(async (req, res) => {
      const { matched } = await handler.handle(req, res)
      if (!matched) res.writeHead(404).end()
    }).listen(3000, () => console.log('http://localhost:3000'))
  })
}
```

`os.router(handlers)` checks the handlers against the contract. `import.meta.main`, true only in the module the process was started with, keeps the server from starting when a test imports a handler file, which runs this module. Node.js has it from 22.18 and 24.2, and so do Bun and Deno.

### Operations

Each operation of the document is a procedure, named after its method and path (`getFilesId`), in both modes. Its route keeps the document's `operationId`, so a document generated back from the router with oRPC's `OpenAPIGenerator` names the operation as the source does. A `head` operation is routed as `HEAD`: with oRPC's [HEAD Method Plugin](https://orpc.dev/docs/plugins/head-method), which answers HEAD with the GET procedure of the path, it takes precedence over that. An oRPC route cannot declare OPTIONS or TRACE, so those operations are left out, and the run names each one after what it generated:

```text
🪐 wakusei: openapi.yaml → api.ts (contract, zod) ✅
⚠️ skipped OPTIONS /files/{id}, which an oRPC route cannot declare
```

An OpenAPI 3.1 `webhooks` entry, a request the API sends to its consumers, is generated as if the API served it, at `/<name>` (after `prefix`). `orderShipped` with a `post` operation is `postOrderShipped`, routed `POST /orderShipped`: a handler file `order-shipped.ts` in server mode, and a procedure of the contract, so a method of the client, in contract mode. That is the procedure of an application that receives the webhook. No option leaves webhooks out: for the API that sends them, generate from a document without them.

### Procedure Input

Path, query and header parameters and the request body make up the input of a procedure, in both modes:

- A body alone is the input as it is.
- Parameters alone are one object, a field per parameter.
- Parameters next to an object body are one object too: the properties of the body join the parameters.
- Header parameters, query parameters of a method other than GET and HEAD (oRPC's compact input reads the query of those only), and a query parameter or body property named like a path parameter (which takes its place there) keep the request in its parts, with oRPC's `inputStructure: 'detailed'`. So do parameters next to a body that has no properties to join them with (an array, a string, a `oneOf`), or whose properties are checked together (a `oneOf` of its keys, `minProperties`, `dependentRequired`, a `type` that allows `null`):

```ts
export const postPetsId = os
  .meta(
    openapi({
      method: 'POST',
      path: '/pets/{id}',
      successStatus: 204,
      inputStructure: 'detailed',
    }),
  )
  .input(z.object({ params: z.object({ id: z.string() }), body: z.array(z.int()) }))
  .handler(async ({ input }) => {
    throw new ORPCError('NOT_IMPLEMENTED')
  })
```

`params`, `query` and `headers` are there when the operation has them, and `body` is required when the request body is. A header is named in lower case, as oRPC reads it; `Accept`, `Content-Type` and `Authorization` are no parameters, as OpenAPI ignores them. A body whose properties join the parameters keeps `type`, `properties`, `required` and annotations; its `additionalProperties` is not checked there, since the parameters are in the same object.

The JSON request body, and the output, are the schemas of `application/json`, or of a media type that differs from it only in case or in parameters (`application/json; charset=utf-8`), as oRPC reads a body. A `+json` type such as `application/problem+json` is not read: oRPC takes such a body as a file, not as JSON.

Without a JSON body, a `multipart/form-data` or `application/x-www-form-urlencoded` form is the body: its values are read from their text as query parameters are (`"3"` for an integer), and a `format: binary` string is a `File`. The client sends a body that holds a `File` as `multipart/form-data` and any other as JSON, both of which an oRPC server reads.

A `$ref` is its component (`PetSchema`) when nothing beside it checks a value (`description`, `default` and `examples` don't). A keyword beside it that does, such as `required: [name]` in OpenAPI 3.1, is checked too.

### Procedure Output

The output of a procedure is the JSON body of its 2xx response. When the operation has several 2xx responses, or one with a required header, the output is oRPC's detailed one (`outputStructure: 'detailed'`), a `{ status, headers, body }` per 2xx response:

```ts
export const putPlanetsId = os
  .meta(openapi({ method: 'PUT', path: '/planets/{id}', outputStructure: 'detailed' }))
  .input(z.object({ id: z.string(), name: z.string() }))
  .output(
    z.union([
      z.object({ status: z.literal(200).meta({ description: 'Updated' }), body: PlanetSchema }),
      z.object({
        status: z.literal(201).meta({ description: 'Created' }),
        headers: z.object({ location: z.string() }),
        body: PlanetSchema,
      }),
    ]),
  )
  .handler(async ({ input }) => {
    throw new ORPCError('NOT_IMPLEMENTED')
  })
```

The handler returns one of them (`{ status: 201, headers: { location }, body }`), and the client receives the status, the headers and the body. A header is named in lower case and read from its text, as a header parameter is; `Content-Type` is no header there, as OpenAPI ignores it. A response without content has no `body`. Each status carries the description of its response, which a document generated back from the router with oRPC's `OpenAPIGenerator` keeps.

4xx and 5xx responses are not part of the output, and not written as oRPC's typed errors (`.errors({ NOT_FOUND: { status: 404, data } })`) either: `OpenAPIHandler` answers an error with a body of its own, `{ defined, code, message, data }`, not with the body the document gives the response, so a server built from them would not answer what the document says. Throw an `ORPCError` with the status the document gives, and write the document's error body with the handler's `errorResponseBodyEncoder` option when a client reads it.

## Examples

[`examples/`](https://github.com/nakita628/wakusei/tree/main/examples) has a todo API in server mode and in contract mode, a handful of files each.

## CLI

```bash
wakusei <input.{yaml,yml,json,tsp}> [-o <output>] [--schema zod|valibot|arktype]
wakusei [--config <file>] [--watch]
```

| Invocation                              | What it does                                                          |
| --------------------------------------- | --------------------------------------------------------------------- |
| `wakusei openapi.yaml`                  | Server mode into `.` (`src/components`, `src/handlers`)               |
| `wakusei openapi.yaml -o api.ts`        | Contract mode, one module (`-o <dir>` writes `<dir>/src/contract.ts`) |
| `wakusei`                               | Runs `./wakusei.config.ts` (prints the usage when there is none)      |
| `wakusei --config config/api.config.ts` | Runs another config file (`-c` for short)                             |
| `wakusei --watch`                       | Runs the config, then again on every change (`-w` for short)          |

With `<input>`, no config file is read. `--config` cannot be combined with `<input>`, `--output` or `--schema`, and `--watch` runs a config file, so it cannot be combined with them either. The command also answers `--help`, `--version` and `--completions <shell>`.

### Watch mode

```bash
npx wakusei --watch
```

Reruns the config on every change to the input documents or to the config itself, and keeps watching when a run fails — a config that does not validate at startup included, so a typo does not end the session. Handler files are merged as on every run: add an operation and its stub appears, while the bodies already written stay put.

The whole directory holding the input document is watched, so a TypeSpec entry that imports its siblings and an external `$ref` both trigger a rerun. What installs and tools write there does not: a file under `node_modules`, or one whose name or directory starts with a dot (`.git`, `.vscode`). When an edit to the config moves `input` to another directory, the watcher follows it. An `input` that is an http(s) URL has no files to watch, so only a change to the config reruns it.

## Client

In contract mode, `client` writes an oRPC client of the contract to `src/lib/client.ts`. It talks to the server over [`OpenAPILink`](https://orpc.dev/docs/openapi/link), which writes each request as oRPC's `OpenAPIHandler` reads it, so an oRPC server built from the same document, in either mode, answers it. It is typed `JsonifiedClient<RouterContractClient<typeof contract>>`, as the oRPC guide types an `OpenAPILink` client: what travels as JSON comes back as JSON (a `Date` as a string).

Its input, and that of `orpc` with `tanstack-query`, is typed by what each schema takes in, not by what it gives the handler. The schemas of path, query and header parameters, and of the fields of a form, take their values as text, the way they arrive. So with Valibot and ArkType an integer, number or boolean parameter is typed `string`. With Zod a boolean is `string`, and an integer or a number is `unknown`. An array is `unknown` with all three. Pass such values as text (`published: 'true'`, `limit: '10'`), or with Zod a number as it is: the link writes the same request either way, the server reads it into the declared type, and answers a value it cannot read with 400.

```ts
// wakusei.config.ts
import { defineConfig } from 'wakusei'

export default defineConfig({
  input: 'openapi.yaml',
  mode: 'contract',
  output: '.',
  client: { baseUrl: { env: 'API_URL', source: 'process.env' } },
})
```

```ts
// src/lib/client.ts
import { createORPCClient } from '@orpc/client'
import type { RouterContractClient } from '@orpc/contract'
import type { JsonifiedClient } from '@orpc/openapi'
import { OpenAPILink } from '@orpc/openapi/fetch'

import { contract } from '../contract'

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, { origin: process.env.API_URL! }),
)
```

```ts
import { client } from './lib/client'

const posts = await client.getPosts({ limit: 10 })
```

| `baseUrl`                                          | `origin` of the link                   |
| -------------------------------------------------- | -------------------------------------- |
| `'/'` (default)                                    | None: the link takes that of the page  |
| `{ env: 'VITE_API_URL' }`                          | `import.meta.env.VITE_API_URL!`        |
| `{ env: 'API_URL', source: 'process.env' }`        | `process.env.API_URL!`                 |
| `{ env: 'API_URL', import: '@/env', name: 'env' }` | `env.API_URL`, with `env` from `@/env` |

A fixed URL is not taken, since it differs between environments. `credentials` passes `credentials` to every `fetch`. The client needs `@orpc/client` next to `@orpc/contract` and `@orpc/openapi`. It imports the contract relatively (under `pathAlias` inside `<output>/src`). Set `client.import` to the package of the contract when the client is written into another package.

Header parameters, the query of every method, and a body property named like a path parameter are sent as the document describes them, through detailed input (see [Procedure Input](#procedure-input)). Two things are written or read as oRPC does, which a server other than oRPC's may not do:

- An array or an object in the query is written in oRPC's [bracket notation](https://orpc.dev/docs/openapi/bracket-notation) (`?tags[0]=a&tags[1]=b`, `?filter[name]=n`), not with the parameter's `style` and `explode` (`?tags=a&tags=b` by default).
- An answer of a `+json` media type such as `application/problem+json` comes back as a `ReadableStream`, not parsed: oRPC parses `application/json` alone, and the contract gives such an answer no output schema.

For such a server, the link takes a `serializer` of its own and interceptors, which the client file keeps (see [Your own options](#your-own-options)).

### Your own options

The client file is yours to edit: [`OpenAPILink`](https://orpc.dev/docs/openapi/link) takes `headers`, `interceptors`, `plugins`, a client context and more, none of which the config knows of. A run keeps what is there and writes only what the config decides:

- the options the config sets (`origin` from `baseUrl`, `fetch` from `credentials`), whose value is replaced; every other option stays
- the imports the client needs, added to the ones you wrote; the import of the contract follows `pathAlias` and `client.import`
- `orpc`, exported with `tanstack-query` and taken out again without it

```ts
// src/lib/client.ts, edited by hand
export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, {
    origin: process.env.API_URL!, // from the config: rewritten on every run
    headers: () => ({ authorization: `Bearer ${token()}` }), // yours: kept
    interceptors: [onError((error) => console.error(error))],
  }),
)
```

The link is found wherever it is built (`const link = new OpenAPILink(...)` on a line of its own works). Options that are not an object literal are left alone, and so is a file that does not parse. A file with no `OpenAPILink` or no `client` in it is written anew.

### TanStack Query

`'tanstack-query': true` also exports `orpc` from the client file: the [TanStack Query utils](https://orpc.dev/docs/integrations/tanstack-query) of the client.

```ts
// wakusei.config.ts
client: { 'tanstack-query': true },
```

```ts
// src/lib/client.ts, after the client
import { createTanstackQueryUtils } from '@orpc/tanstack-query'

export const orpc = createTanstackQueryUtils(client)
```

```ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { orpc } from './lib/client'

const queryClient = useQueryClient()
const posts = useQuery(orpc.getPosts.queryOptions({ input: { limit: 10 } }))
const createPost = useMutation(
  orpc.postPosts.mutationOptions({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.getPosts.key() }),
  }),
)
```

The utils build options and keys, not hooks, so they go with every TanStack Query adapter (React, Vue, Solid, Svelte, Angular). They need `@orpc/tanstack-query` and the adapter you use.

## Vite Plugin

Watches your OpenAPI spec and `wakusei.config.ts` for changes, then auto-regenerates code on save.

Requires `wakusei.config.ts` in your project root.

When an edit to the config moves an output, the plugin removes what it wrote at the old place: the file, or the modules and the barrel of a split directory, then the directory when nothing else is left in it. A file of yours stays.

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import { wakuseiVite } from 'wakusei/vite-plugin'

export default defineConfig({
  plugins: [wakuseiVite()],
})
```

## Handler Merge

Re-running after updating your OpenAPI spec is safe — your hand-written code is preserved:

- The builder a procedure starts from — `base.meta(…)` with `base = os.$context<Context>()` of your own, or `authed.getItems.handler(…)` in a template, is kept as you wrote it, so a context and typed errors declared once last
- `.use()`, `.errors()` and any other call the generator does not write — kept as written in their original positions, each before the generated call it stood before (or the next one, when the document takes that call away: an `.output()` whose response lost its schema)
- Handlers — your implementation is kept, whether it is a block, an expression (`async () => readPosts()`) or a function of your own (`.handler(listPosts)`)
- `.callable()` / `.actionable()` — post-handler modifiers are preserved. In oRPC 2 they exist once `import '@orpc/server/extensions/callable'` or `import '@orpc/next/extensions/actionable'` has run: [oRPC asks](https://orpc.dev/docs/client/server-side) for the callable one in a module that always runs during initialization, such as the file of your base builder. A handler file that holds such an import keeps it, as below
- Helpers — every other top-level statement (a function, a constant, a type, a template's own `const os = implement(contract).$context<Context>()`) is kept with its comments and in its place: above the procedures, before the procedure it stood before, or after them all. A statement the generator writes too comes back as generated, unless your code declares a name it declares (`const os`): yours wins. A template's `const os = implement(contract)`, as the generator wrote it, is left out once no procedure starts from `os`, and once the handler files import `os` from `src/index.ts` ([Template](#template))
- Imports — an import of a module the generator does not write is kept as it is. Of an import of one it does (`@orpc/*`, `zod`, `valibot`, `arktype`, the schemas, the contract, the `src/index.ts` a template's `os` is imported from), the generated specifiers are written again, and the ones you added (`ORPCError` beside `os`) are kept while your code still reads them; a side-effect import (`import '@orpc/server/extensions/callable'`) is kept as it is

New routes are added as stubs. A stub takes `({ input })` when the operation has an input, and nothing when it has none, and throws `ORPCError('NOT_IMPLEMENTED')`: it type-checks whatever the output, and a request to it answers 501 until you write the handler. A stub written by an earlier version (an empty block) is a stub too, and is written again as one that throws. A handler that takes what a stub takes (`async () =>` or `async ({ input }) =>`) has that argument written again on every run, so it follows the document; any other argument, such as `async ({ input, context }) =>`, is yours and is kept as you wrote it. Deleted routes are removed, and a handler file no route maps to any more is deleted.

Each handler file is named after the first segment of its paths in kebab-case: `/realTimeEvents` and `/realTimeEvents/{id}` go to `real-time-events.ts`, `/user_profiles` to `user-profiles.ts`, a path that starts with a parameter to `root.ts`, and `/index` to `index-resource.ts`, since `index.ts` is the barrel. Only the filename changes; the procedures keep their names (`getRealTimeEvents`). A procedure is named after its method and the words of its path (`getPostsPostId`). Paths that differ only in what is not a word spell the same name, so every such operation after the shortest path gets a number: `/groups/{id}/epics` is `getGroupsIdEpics` and `/groups/{id}/-/epics` is `getGroupsIdEpics2`. A handler stays with its route, not with its name: an existing procedure is first the one that declares the same method and path, so when the document loses `/groups/{id}/epics` and `/groups/{id}/-/epics` takes the name `getGroupsIdEpics`, it keeps the handler written for it. The handlers of a contract declare no route and are found by name. An existing file is the file of a resource when its name is the expected one in another case, when it reads as the same resource (`realTimeEvents.ts` or `real_time_events.ts` for `real-time-events.ts`, `Index.ts` for `index-resource.ts`), or else when it differs only in case and in characters that are no letter or digit: it is merged into, keeps its name and is not deleted, so files are never renamed. When several existing files hold the procedures of one resource (`userProfiles.ts` and `user_profiles.ts`, written before kebab-case), one is merged into, and what the others implement of those procedures is carried into it: the handler, the `.use()` middleware, the calls after `.handler()` and the imports they use. A name a carried handler reads keeps what it reads: when the file it goes to imports that name from somewhere else, it comes under a name of its own (`import { read as read2 } from '../summary'`) and the handler reads that. When that cannot be done (the handler declares the name itself, or it reads a helper of its file that the other file has another of), the run stops before it writes a file and names the handler. A file carried whole is deleted. One that still holds something else (a helper, an implementation the first file has its own of, or code that does not parse) is left as it is, unexported, for you to move by hand.

## Full Config Reference

`mode: 'contract'` writes an `@orpc/contract` router; `template` opts into handler stubs implementing it ([Template](#template)) and `client` into a typed client (both rejected in server mode). With a `.ts` file as `output`, both still apply: `template.output` (default `src/handlers`) and `client.output` are taken from the working directory, and the contract is imported from that file. Without `components` and without an `export*` flag for another kind, contract mode declares the schemas in `src/contract.ts` itself, so the router and its schemas are one file; set `components` (`components: {}` is enough for `src/components/index.ts`) to give them a module of their own. `components.output` (one aggregate file) is mutually exclusive with the per-type fields (`schemas`, `responses`, ...). Server mode is the one-shot CLI (`wakusei openapi.yaml`) and does not need a config file.

`pathAlias`, `prefix` and `package` are checked here because they are spliced into the generated code verbatim: a quote, a backslash or whitespace would close a `'...'` literal early.

A generated file imports the schemas relatively, under `pathAlias` when they are written inside `<output>/src`, and by `package` when they are written into another package — the directory of the nearest `package.json` above an output is its package. A file that would import them from another package without one fails the run and names the field to set. The `src/index.ts` of a template imports the contract the same way, relatively or under `pathAlias`, and so do handler stubs that have their own `os`; the others import `os` relatively (`..`). Once `pathAlias` is set, a handler file written before it has its relative import of the schemas or the contract rewritten under it.

These imports, and the barrels, have no extension (`../components`, `export * from './posts'`), as bundlers read them. A project on `module: "NodeNext"`, or one that runs its TypeScript with Node's type stripping, sets `importExtension`. With `'.js'`, a module is imported by its filename with that extension (`./posts.js`), and a directory by its `index.js` (`../components/index.js`); `'.ts'` suits `rewriteRelativeImportExtensions` or `allowImportingTsExtensions`. An import under `pathAlias` takes it too, and one by `package` does not. Setting it, or changing it, rewrites those imports of the handler files written before, as `pathAlias` does, but not those of a template's `src/index.ts`, which is yours once written.

```ts
// wakusei.config.ts
import { defineConfig } from 'wakusei'

export default defineConfig({
  // OpenAPI or TypeSpec entry document (.yaml, .yml, .json, .tsp), or the http(s) URL of one
  input: 'openapi.yaml',

  // oxfmt FormatConfig for every generated file
  // @see https://www.npmjs.com/package/oxfmt
  format: {},

  // Base directory of the generated tree, or a .ts file for one module
  output: '.',

  // 'server' | 'contract'. 'server' is the CLI one-shot (`wakusei openapi.yaml`)
  mode: 'contract',

  // Validation library: 'zod' | 'valibot' | 'arktype' (default 'zod')
  schema: 'zod',

  // Contract mode only: handler stubs (default directory src/handlers), and the index.ts
  // above them, which exports the implementer they import (written once, then yours)
  template: { output: 'src/handlers' },

  // Contract mode only: a typed client of the contract over OpenAPILink
  client: {
    output: 'src/lib/client.ts', // default
    // '/' (default, the origin of the page) | { env, source? } | { env, import, name? }
    baseUrl: { env: 'VITE_API_URL', source: 'import.meta.env' },
    credentials: 'include', // passed to every fetch
    'tanstack-query': true, // also export orpc, the TanStack Query utils (default false)
    // import: '@packages/contract', // the contract's package, from another package
  },

  // as const on generated component objects (default false); the contract router always has it
  readonly: false,

  // Prefix prepended to every generated route path
  prefix: '/api/v1',

  // Import prefix that stands for <output>/src, for files in that package
  pathAlias: '@/',

  // Extension of the imports between generated files: './items.js', and
  // '../components/index.js' for a directory ('.js' | '.ts'; none by default)
  importExtension: '.js',

  // Export options (OpenAPI Components Object). A flagged kind is generated;
  // without components.output each one gets its own file. *Types adds
  // export type next to each schema, parameter, header or media type.
  exportSchemas: true, // schema constants stay export const (handlers import them)
  exportSchemasTypes: true, // export type for each schema (default true)
  exportResponses: true, // generate components.responses
  exportParameters: true, // generate components.parameters
  exportParametersTypes: true, // export type for each parameter schema
  exportExamples: true, // generate components.examples
  exportRequestBodies: true, // generate components.requestBodies
  exportHeaders: true, // generate components.headers
  exportHeadersTypes: true, // export type for each header schema
  exportSecuritySchemes: true, // generate components.securitySchemes
  exportLinks: true, // generate components.links
  exportCallbacks: true, // generate components.callbacks
  exportPathItems: true, // generate components.pathItems
  exportMediaTypes: true, // generate components.mediaTypes
  exportMediaTypesTypes: true, // export type for each media type schema

  // Contract mode without `components` (and without a flagged kind above) declares
  // the schemas in src/contract.ts; `components: {}` moves them to src/components/index.ts.
  // `output` (single file) and the per-type fields below are mutually exclusive.
  // `exportTypes` applies only to schemas / parameters / headers / mediaTypes.
  // `split: true` writes one file per entry into a directory, behind an index.ts barrel.
  // A run removes the modules of entries the document no longer has (those the barrel
  // named) and leaves any other file there.
  // `package` names the package an output is written into, for the generated
  // files of other packages: `components.package` goes with `output`.
  components: {
    // output: 'src/components/index.ts',
    // package: '@packages/components',
    schemas: {
      output: 'packages/schemas/src',
      exportTypes: true,
      split: true,
      package: '@packages/schemas',
    },
    responses: {
      output: 'src/responses',
      split: true,
    },
    parameters: {
      output: 'src/parameters',
      exportTypes: true,
      split: true,
    },
    examples: {
      output: 'src/examples',
      split: true,
    },
    requestBodies: {
      output: 'src/requestBodies',
      split: true,
    },
    headers: {
      output: 'src/headers',
      exportTypes: true,
      split: true,
    },
    securitySchemes: {
      output: 'src/securitySchemes',
      split: true,
    },
    links: {
      output: 'src/links',
      split: true,
    },
    callbacks: {
      output: 'src/callbacks',
      split: true,
    },
    pathItems: {
      output: 'src/pathItems',
      split: true,
    },
    mediaTypes: {
      output: 'src/mediaTypes',
      exportTypes: true,
      split: true,
    },
  },
})
```

Unknown keys are rejected, and an invalid config names the field (`Invalid config: schema: Expected "zod" | "valibot" | "arktype"`).

## Contributing

If you find any issues or have suggestions, please open an issue at [GitHub Issues](https://github.com/nakita628/wakusei/issues). To send a pull request, see [CONTRIBUTING.md](https://github.com/nakita628/wakusei/blob/main/CONTRIBUTING.md).

## License

Distributed under the MIT License. See [LICENSE](https://github.com/nakita628/wakusei?tab=MIT-1-ov-file) for more information.

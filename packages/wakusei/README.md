# Wakusei

![Wakusei logo](https://raw.githubusercontent.com/nakita628/wakusei/refs/heads/main/assets/icon/wakusei.png)

```bash
npm install -D wakusei
```

## OpenAPI to oRPC Code Generator

**Wakusei** generates type-safe [oRPC](https://orpc.dev/) code from [OpenAPI](https://www.openapis.org/) / [TypeSpec](https://typespec.io/) specifications.

- OpenAPI schemas to validation schemas (`zod` | `valibot` | `arktype`)
- [oRPC](https://orpc.dev/) procedures with `@orpc/server` or `@orpc/contract`, with the document's 4xx and 5xx responses as typed errors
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

export type Message = z.infer<typeof MessageSchema>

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

Each procedure is written inline in the router, which ends with `as const`. A schema of `components.schemas` is declared as `<Key>Schema`, and the type it infers is exported under its key: `Message` beside `MessageSchema`.

### Server Mode

```bash
npx wakusei openapi.yaml
```

output:

```ts
// src/components/index.ts
import * as z from 'zod'

export const MessageSchema = z.object({ message: z.string() })

export type Message = z.infer<typeof MessageSchema>
```

```ts
// src/handlers/orpc.ts
import { openapi } from '@orpc/openapi'
import { os } from '@orpc/server'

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
  .handler(async () => {})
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

export const os = implement(contract)
```

```ts
// src/handlers/orpc.ts
import { os } from '..'

export const getOrpc = os.getOrpc.handler(async () => {})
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

An OpenAPI 3.1 `webhooks` entry, a request the API sends to its consumers, is generated as if the API served it, at `/<name>` (after `prefix`). `orderShipped` with a `post` operation is `postOrderShipped`, routed `POST /orderShipped`: a handler file `order-shipped.ts` in server mode, and a procedure of the contract, so a method of the client, in contract mode. That is the procedure of an application that receives the webhook. No option leaves webhooks out: for the API that sends them, generate from a document without them. In server mode, a webhook served at the method and path of an operation of `paths` (`orders` with a `post` beside `POST /orders`) stops the run before it writes a file, naming both: oRPC routes a request to one procedure per method and path, so a server cannot serve both, and their handlers could not be told apart. Give the webhook another name in the document, or generate from one without it.

A Path Item with a `$ref` is the Path Item it points to, through each `$ref` that one has in turn, with what it has beside the `$ref`: `/pets` with `$ref: '#/components/pathItems/Read'` and a `post` has the `get` of `Read` and its own `post`, each reading the `parameters` beside the `$ref`. Where both have a field, which OpenAPI leaves undefined, the one beside the `$ref` is kept, as swagger-parser merges a `$ref` into another file. A `$ref` that goes round in a cycle or points to no Path Item stops the run before it writes a file, naming where the document has it: read as a Path Item without operations, its procedures would look as if they had left the document, and the merge would remove their handlers.

### Procedure Input

Path, query and header parameters and the request body make up the input of a procedure, in both modes:

- A body alone is the input as it is; it may be absent (`undefined`) unless the request body is `required: true`.
- Parameters alone are one object, a field per parameter.
- Parameters next to an object body are one object too: the properties of the body join the parameters.
- Header parameters, query parameters of a method other than GET and HEAD (oRPC's compact input reads the query of those only), and a query parameter or body property named like a path parameter (which takes its place there) keep the request in its parts, with oRPC's `inputStructure: 'detailed'`. So do parameters next to a body that has no properties to join them with (an array, a string, a `oneOf`), that requires a key it has no property for (`required: [payload]` without a `payload` property, whose value can be anything), whose properties are checked together (a `oneOf` of its keys, `minProperties`, `dependentRequired`, a `type` that allows `null`), that has `properties` beside its `$ref`, or whose component has them beside a `$ref` of its own (the properties of both schemas check the body), or that requires a key while the request body itself is optional (joined, the key would be required on a call without a body):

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
  .handler(async ({ input }) => {})
```

`params`, `query` and `headers` are there when the operation has them, and `body` is required when the request body is. A header is named in lower case, as oRPC reads it, so the operation's declaration of a header overrides the Path Item's in any case (`x-region` over `X-Region`); `Accept`, `Content-Type` and `Authorization` are no parameters, as OpenAPI ignores them. A body whose properties join the parameters keeps `type`, `properties`, `required` and annotations; its `additionalProperties` is not checked there, since the parameters are in the same object.

The JSON request body, and the output, are the schemas of `application/json`, or of a media type that differs from it only in case or in parameters (`application/json; charset=utf-8`), as oRPC reads a body. A `+json` type such as `application/problem+json` is not read: oRPC takes such a body as a file, not as JSON. Without `application/json`, the JSON media types of a request body must have one schema: oRPC reads each of them as JSON and a procedure has one input validator, so a request body whose `application/json; profile=small` and `application/json; profile=large` have different schemas stops the run before it writes a file (annotations such as `description` or `example`, and a `$ref` to a component of the same schema, make no difference). Give them one schema, or add `application/json`, whose schema is then the one checked.

Without a JSON body, a `multipart/form-data` or `application/x-www-form-urlencoded` form is the body: its values are read from their text as query parameters are (`"3"` for an integer), and a `format: binary` string is a `File`. The client sends a body that holds a `File` as `multipart/form-data` and any other as JSON, both of which an oRPC server reads.

A `$ref` is its component (`PetSchema`) when nothing beside it checks a value (`description`, `default` and `examples` don't). A keyword beside it that does, such as `required: [name]` in OpenAPI 3.1, is checked too.

A required property marked `readOnly` may be left out of a request, and one marked `writeOnly` out of a response, as OpenAPI says. A component with such a property is declared again for the direction that reads it otherwise, `PetRequestSchema` and `PetResponseSchema` beside `PetSchema`, and the input, the output and the errors name that form: a `POST /pets` that takes and gives `Pet`, whose required `id` is `readOnly`, is `.input(PetRequestSchema).output(PetSchema)`, so a request without the `id` reaches its handler. A webhook is read as the document has it: the API sends its payload and the receiver the reply, so neither `readOnly` nor `writeOnly` leaves a property out of them.

A schema that a `$ref` points to outside `components.schemas` becomes a component of its own, named after where the document has it, with a number after a name already taken: bundling keeps a schema file that two places use in one of them, `$ref: './Pet.yaml'` in the body and the response of `POST /pets` both use `PathsPetsPostRequestBodyContentApplicationJsonSchema`. The same goes for a `$ref` written to the schema of another operation or of `components.parameters` (`#/components/parameters/Count/schema` is `ComponentsParametersCountSchema`). Name the file under `components.schemas` (`Pet: { $ref: './Pet.yaml' }`) to have it declared as `PetSchema`.

A component is declared for JSON values, but a parameter, a response header and the values of a form arrive as text. There, a `$ref` is read as the schema it points to, with the keywords beside it, as if the document had that schema in its place: with `Count` an `integer` of `minimum: 1`, `count: { $ref: '#/components/schemas/Count' }` takes `?count=3` as the number 3. A component whose declaration reads its text as well, such as a string or an `enum` of strings, stays the component (`StatusSchema`). So do the members a `discriminator` names, and a `$ref` that leads back to the component it is in: their numbers and booleans are not read from text.

### Procedure Output

The output of a procedure is the JSON body of its 2xx response. A `2XX` range stands for the method's conventional success status (201 for POST, 204 for DELETE without content, 200 otherwise) when the operation declares no 2xx status; a declared status takes the place of the range. When the operation has several 2xx responses, or one with a required header, the output is oRPC's detailed one (`outputStructure: 'detailed'`), a `{ status, headers, body }` per 2xx response:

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
  .handler(async ({ input }) => {})
```

The handler returns one of them (`{ status: 201, headers: { location }, body }`), and the client receives the status, the headers and the body. A header is named in lower case and read from its text, as a header parameter is; `Content-Type` is no header there, as OpenAPI ignores it. A header with a `$ref` is the Header Object it points to, through each `$ref` that one has in turn (an alias of `components.headers` with a description of its own); one whose `$ref` goes round in a cycle or points to no Header Object stops the run before it writes a file. A response without content has no `body`. Each status carries the description of its response, which a document generated back from the router with oRPC's `OpenAPIGenerator` keeps.

4xx and 5xx responses are not part of the output: they are the errors of the procedure ([Procedure Errors](#procedure-errors)).

### Procedure Errors

Each 4xx and 5xx response of an operation is one of oRPC's [typed errors](https://orpc.dev/docs/error-handling#typesafe-errors), in both modes. The description of the response is its `message`, and its JSON body its `data`:

```ts
export const getPlanetsId = os
  .meta(openapi({ method: 'GET', path: '/planets/{id}' }))
  .input(z.object({ id: z.string() }))
  .output(PlanetSchema)
  .errors({
    UNAUTHORIZED: { message: 'Sign in first' },
    NOT_FOUND: { message: 'No such planet', data: ErrorSchema },
  })
  .handler(async ({ input }) => {})
```

Each is named by the code oRPC's `COMMON_ERROR_STATUSES` gives its status, [the one](https://orpc.dev/docs/openapi/handler#custom-error-response) `OpenAPIHandler` answers the code with:

| Status | Code                    | Status | Code                     | Status | Code                    |
| ------ | ----------------------- | ------ | ------------------------ | ------ | ----------------------- |
| 400    | `BAD_REQUEST`           | 401    | `UNAUTHORIZED`           | 402    | `PAYMENT_REQUIRED`      |
| 403    | `FORBIDDEN`             | 404    | `NOT_FOUND`              | 405    | `METHOD_NOT_SUPPORTED`  |
| 406    | `NOT_ACCEPTABLE`        | 408    | `TIMEOUT`                | 409    | `CONFLICT`              |
| 410    | `GONE`                  | 411    | `LENGTH_REQUIRED`        | 412    | `PRECONDITION_FAILED`   |
| 413    | `PAYLOAD_TOO_LARGE`     | 415    | `UNSUPPORTED_MEDIA_TYPE` | 422    | `UNPROCESSABLE_CONTENT` |
| 428    | `PRECONDITION_REQUIRED` | 429    | `TOO_MANY_REQUESTS`      | 499    | `CLIENT_CLOSED_REQUEST` |
| 500    | `INTERNAL_SERVER_ERROR` | 501    | `NOT_IMPLEMENTED`        | 502    | `BAD_GATEWAY`           |
| 503    | `SERVICE_UNAVAILABLE`   | 504    | `GATEWAY_TIMEOUT`        |        |                         |

`message` is left out when the description is empty, and `data` when the response has no JSON body. That body is the one of `application/json`, or of a media type that differs from it only in case or in parameters, as for the output; without one, the one of a `+json` type such as `application/problem+json`. That type is no output, but the data of an error is sent as JSON whatever the type of the response.

A status the table has no code for (423, 507) is left out, and the run names each one after what it generated:

```text
🪐 wakusei: openapi.yaml → api.ts (contract, zod) ✅
⚠️ skipped the 423 response of PUT /files/{id}, which oRPC's COMMON_ERROR_STATUSES has no code for
```

`default` and a range (`4XX`) name no status, and are left out without a word.

`OpenAPIHandler` answers an error with the status of its code, so the document's, and with a body of oRPC's own, `{ defined, code, message, data }`. The error is defined when the procedure declares its code and its data passes the schema: thrown through `errors` (`throw errors.NOT_FOUND({ data })`, whose message is the description), or as an `ORPCError` (`new ORPCError('NOT_FOUND', { data })`). The client reads a defined error typed, with its `data`, once [`isDefinedError`](https://orpc.dev/docs/client/error-handling#using-safe-and-isdefinederror) narrows it:

```ts
const [error, planet] = await safe(client.getPlanetsId({ id: 'earth' }))
if (isDefinedError(error) && error.code === 'NOT_FOUND') console.log(error.data.message)
```

oRPC answers an input that its schemas reject with a `BAD_REQUEST` of its own, whose data is `{ issues }`. When the document gives 400 a body, that error is defined only if the schema takes this data, which is then sent as the schema parses it: one whose properties are all optional takes it, and Zod and Valibot leave out the `issues` it does not declare. oRPC's [Validation Customization](https://orpc.dev/docs/recipes/validation-customization) shows how to answer such an input with an error of your own.

To answer and read the body the document gives instead of oRPC's, set the error options of the handler, the client (a run keeps them in its file, see [Your own options](#your-own-options)) and `OpenAPIGenerator`:

```ts
// The server: the body of a defined error is its data, and one without data has none.
const handler = new OpenAPIHandler(router, {
  errorResponseBodyEncoder: (error) => (error.defined ? error.data : error.toJSON()),
})
```

```ts
// src/lib/client.ts: a body that is no oRPC error is the data of the code of its status, and
// the plugin makes the error defined when the data passes the schema (it checks the output too).
import { COMMON_ERROR_STATUSES, createORPCClient, isORPCErrorJson, ORPCError } from '@orpc/client'
import { ResponseValidationPlugin } from '@orpc/contract/plugins'

const codes = new Map<number, string>(
  Object.entries(COMMON_ERROR_STATUSES).map(([code, status]) => [status, code]),
)

export const client: JsonifiedClient<RouterContractClient<typeof contract>> = createORPCClient(
  new OpenAPILink(contract, {
    origin: process.env.API_URL!,
    errorResponseBodyDecoder: (body, response, defaultError) => {
      const code = codes.get(response.status)
      return code === undefined || isORPCErrorJson(body)
        ? defaultError()
        : new ORPCError(code, { data: body })
    },
    plugins: [new ResponseValidationPlugin(contract)],
  }),
)
```

```ts
// A document generated back from the router: the body of a status is the data of its error.
const spec = await new OpenAPIGenerator().generate(router, {
  errorResponseBodySchema: ([error]) =>
    error?.dataOptional === false ? error.dataJsonSchema : undefined,
})
```

The client reads such an error with oRPC's message for its code (`Not Found`), as the body does not carry the description. For errors sent as `application/problem+json`, set `errorResponseContentType: 'application/problem+json'` on all three.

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

The link is the one `client` is built from: written in its declaration, or in a `const` of its own that the declaration names (`const link = new OpenAPILink(...)`, then `createORPCClient(link)`). Another `OpenAPILink` of the file, of a second client say, is yours and stays as it is, before `client` or after it. When `client` is built another way, the one `OpenAPILink` of the file is its link; with several, the run cannot tell which, and stops before it writes the file. Options that are not an object literal are left alone, and so is a file that does not parse. A file with no `OpenAPILink` or no `client` in it is written anew.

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
- `.use()` and any other call the generator does not write — kept as written in their original positions, each before the generated call it stood before (or the next one, when the document takes that call away: an `.output()` whose response lost its schema)
- `.errors()` — the generator writes one, of the errors of the document ([Procedure Errors](#procedure-errors)). One of yours is kept as any other call, without the codes the document gives, which the generated one holds; one that holds nothing else is left out. An error the document no longer gives (a 404 it drops) cannot be told from one of yours, so it stays where an earlier run wrote it: take it out by hand
- Handlers — your implementation is kept, whether it is a block, an expression (`async () => readPosts()`) or a function of your own (`.handler(listPosts)`)
- `.callable()` / `.actionable()` — post-handler modifiers are preserved. In oRPC 2 they exist once `import '@orpc/server/extensions/callable'` or `import '@orpc/next/extensions/actionable'` has run: [oRPC asks](https://orpc.dev/docs/client/server-side) for the callable one in a module that always runs during initialization, such as the file of your base builder. A handler file that holds such an import keeps it, as below
- Helpers — every other top-level statement (a function, a constant, a type, a template's own `const os = implement(contract).$context<Context>()`) is kept with its comments and in its place: above the procedures, before the procedure it stood before, or after them all. A statement the generator writes too comes back as generated, unless your code declares a name it declares (`const os`): yours wins. A template's `const os = implement(contract)`, as the generator wrote it, is left out once no procedure starts from `os`, and once the handler files import `os` from `src/index.ts` ([Template](#template)). A new route whose procedure takes the name of one of your helpers or imports (`export const getPetsCount = () => …` when `GET /pets/count` is added) stops the run before it writes a file, naming the file and the name: rename yours, and what reads it, then run again
- Imports — an import of a module the generator does not write is kept as it is. Of an import of one it does (`@orpc/*`, `zod`, `valibot`, `arktype`, the schemas, the contract, the `src/index.ts` a template's `os` is imported from), the generated specifiers are written again, and the ones you added (`ORPCError` beside `os`) are kept while your code still reads them; a side-effect import (`import '@orpc/server/extensions/callable'`) is kept as it is

New routes are added as stubs. A stub takes `({ input })` when the operation has an input, and nothing when it has none, and its body is empty, for you to write. Until you do, the stub of an operation that has an output does not type-check, as its handler returns nothing, and a request to it answers 500, as the output it returns does not validate; the stub of one without an output answers its success status. A stub written by an earlier version (one that throws `ORPCError('NOT_IMPLEMENTED')`) is a stub too, and is written again as an empty one. A handler that takes what a stub takes (`async () =>` or `async ({ input }) =>`) has that argument written again on every run, so it follows the document; any other argument, such as `async ({ input, context }) =>`, is yours and is kept as you wrote it. Deleted routes are removed, and a handler file no route maps to any more is deleted.

A server written into one module (`mode: 'server'` with a `.ts` file as `output`) is merged the same way, with the schemas it declares written again as the document has them: a schema of the document is the generator's under its name and the name of its type (`PetSchema` and `Pet`), and a run stops before it writes the file when an import of yours binds that name, or a type, class, enum or namespace of yours declares it (an `interface Pet`, an `export type Pet` other than the generator's). A value of yours under the name of a type (`const Pet`) stays beside it, as TypeScript keeps the two apart. The types an earlier version wrote beside a recursive schema (`type NodeType`) are taken out, unless code of yours reads them. A schema named after a global type exports its type with `Type` after the key (`ErrorType` for `Error`), so the global type keeps its name in that module. The type an earlier version wrote under the key (`export type Error = z.infer<typeof ErrorSchema>`) stays as code of yours, since your code may read it: take it out by hand once nothing does. A schema the document no longer has cannot be told from a helper of yours, so it stays where an earlier run wrote it: take it out by hand. A contract in one module holds no code of yours, and is written again on every run.

Each handler file is named after the first segment of its paths in kebab-case: `/realTimeEvents` and `/realTimeEvents/{id}` go to `real-time-events.ts`, `/user_profiles` to `user-profiles.ts`, a path that starts with a parameter to `root.ts`, and `/index` to `index-resource.ts`, since `index.ts` is the barrel. Only the filename changes; the procedures keep their names (`getRealTimeEvents`). A procedure is named after its method and the words of its path (`getPostsPostId`). Paths that differ only in what is not a word spell the same name, so every such operation after the shortest path gets a number: `/groups/{id}/epics` is `getGroupsIdEpics` and `/groups/{id}/-/epics` is `getGroupsIdEpics2`. A handler stays with its route, not with its name: an existing procedure is first the one that declares the same method and path, so when the document loses `/groups/{id}/epics` and `/groups/{id}/-/epics` takes the name `getGroupsIdEpics`, it keeps the handler written for it. The handlers of a contract declare no route and are found by name. An existing file is the file of a resource when its name is the expected one in another case, when it reads as the same resource (`realTimeEvents.ts` or `real_time_events.ts` for `real-time-events.ts`, `Index.ts` for `index-resource.ts`), or else when it differs only in case and in characters that are no letter or digit: it is merged into, keeps its name and is not deleted, so files are never renamed. When several existing files hold the procedures of one resource (`userProfiles.ts` and `user_profiles.ts`, written before kebab-case), one is merged into, and what the others implement of those procedures is carried into it: the handler, the `.use()` middleware, the calls after `.handler()` and the imports they use. A name a carried handler reads keeps what it reads: when the file it goes to imports that name from somewhere else, it comes under a name of its own (`import { read as read2 } from '../summary'`) and the handler reads that. When that cannot be done (the handler declares the name itself, or it reads a helper of its file that the other file has another of), the run stops before it writes a file and names the handler. A file carried whole is deleted. One that still holds something else (a helper, an implementation the first file has its own of, or code that does not parse) is left as it is, unexported, for you to move by hand.

## Full Config Reference

`mode: 'contract'` writes an `@orpc/contract` router; `template` opts into handler stubs implementing it ([Template](#template)) and `client` into a typed client (both rejected in server mode). With a `.ts` file as `output`, both still apply: `template.output` (default `src/handlers`) and `client.output` are taken from the working directory, and the contract is imported from that file. That file is one module, which declares the schemas only (`exportSchemasTypes` applies there): `components` and the `export*` flag of any other kind are rejected with it, in both modes, so use a directory as `output` to write them. Without `components` and without an `export*` flag for another kind, contract mode declares the schemas in `src/contract.ts` itself, so the router and its schemas are one file; set `components` (`components: {}` is enough for `src/components/index.ts`) to give them a module of their own. `components.output` (one aggregate file) is mutually exclusive with the per-type fields (`schemas`, `responses`, ...). Server mode is the one-shot CLI (`wakusei openapi.yaml`) and does not need a config file.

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
  // without components.output each one gets its own file. Rejected, but for
  // exportSchemas and exportSchemasTypes, when output is a .ts file. *Types adds
  // export type next to each schema, parameter, header or media type, named after
  // its key: `export type Pet` beside `PetSchema`, `LimitParams` beside `LimitParamsSchema`.
  // A schema's type has `Type` after the key where the key would hide a global type
  // (`ErrorType` for `Error`, `ResponseType` for `Response`) or take the name of another
  // kind's constant (`ErrorResponseType` beside the response `Error`).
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

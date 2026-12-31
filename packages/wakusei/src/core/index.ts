import path from 'node:path'

import { Data, Effect } from 'effect'
import type { OpenAPI } from 'oas-truth'

import { WriteOptions } from '../context/index.js'
import { makeSkippedErrorResponses } from '../helper/errors.js'
import { hoistSchemas } from '../helper/hoist.js'
import {
  makeConflictingJsonBodies,
  makeOperations,
  makeSharedRoutes,
  makeSkippedOperations,
  makeUnresolvedHeaders,
  makeUnresolvedPathItems,
} from '../helper/operations.js'
import { OpenAPIError, parseOpenAPI } from '../openapi/index.js'
import { writeClient } from './client.js'
import { writeComponents } from './components.js'
import type { WakuseiConfig } from './layout.js'
import { resolveLayout } from './layout.js'
import { resolvePackageRoots } from './packages.js'
import { writeContract, writeServer, writeSingleFile, writeTemplate } from './procedures.js'

/**
 * In server mode, two operations of the document share a route (a webhook served at the path
 * of an operation of `paths`): a server serves one of them only, and the merge cannot tell
 * their handlers apart. The run stops before it writes a file.
 */
export class RouteConflictError extends Data.TaggedError('RouteConflictError')<{
  readonly message: string
}> {}

/**
 * Parses the spec and writes the oRPC code the config describes, formatting with its
 * `format` block: one module when `output` is a `.ts` file (with the handler stubs of its
 * contract under the working directory), otherwise the components first, then the server
 * handlers or the contract (whose modules import them). Which
 * package each output is in decides how those imports are written. With `client`, the
 * client of the contract comes next, when there is a contract (an operation) to call, and
 * with `template`, the handler stubs last: they read what the run wrote (`writeTemplate`).
 * The `FileSystem` everything writes through comes from the caller's environment.
 *
 * Answers with the warnings of the run: each operation it skipped (OPTIONS, TRACE), and each
 * 4xx or 5xx response that has no typed error, as no code of oRPC answers its status.
 */
export function orpc(config: WakuseiConfig) {
  return Effect.gen(function* () {
    const openapi = hoistSchemas(yield* parseOpenAPI(config.input))
    yield* writeOutputs(openapi, config)
    return {
      warnings: [
        ...makeSkippedOperations(openapi).map(
          (operation) => `skipped ${operation}, which an oRPC route cannot declare`,
        ),
        ...makeSkippedErrorResponses(makeOperations(openapi)).map(
          (response) => `skipped ${response}, which oRPC's COMMON_ERROR_STATUSES has no code for`,
        ),
      ],
    }
  }).pipe(Effect.provideService(WriteOptions, { format: config.format ?? {} }))
}

/**
 * What {@link orpc} writes, as it says. A Path Item whose `$ref` goes round in a cycle or points
 * to no Path Item stops it before it writes a file, as an `OpenAPIError`: read as one without
 * operations, its procedures would look as if they had left the document, and the merge would
 * remove their handlers. So does a header of a 2xx response whose `$ref` cannot be followed to
 * a Header Object: left out, a required header would go unchecked. So does a request body whose
 * JSON media types have different schemas (see {@link makeConflictingJsonBodies}). So, in
 * server mode, does a route two operations share (see {@link RouteConflictError}).
 */
function writeOutputs(openapi: OpenAPI, config: WakuseiConfig) {
  return Effect.gen(function* () {
    const unresolved = makeUnresolvedPathItems(openapi)
    if (unresolved.length > 0) {
      return yield* new OpenAPIError({
        message: `cannot follow the $ref of a Path Item to a Path Item of the document:\n${unresolved.map((entry) => `  ${entry}`).join('\n')}`,
      })
    }
    const headers = makeUnresolvedHeaders(openapi)
    if (headers.length > 0) {
      return yield* new OpenAPIError({
        message: `cannot follow the $ref of a response header to a Header Object of the document:\n${headers.map((entry) => `  ${entry}`).join('\n')}`,
      })
    }
    const conflicting = makeConflictingJsonBodies(openapi)
    if (conflicting.length > 0) {
      return yield* new OpenAPIError({
        message: `cannot check a request body whose JSON media types have different schemas: oRPC reads each of them as JSON, and a procedure has one input validator; give them one schema, or add an \`application/json\` media type, whose schema is the one checked, then run again:\n${conflicting.map((entry) => `  ${entry}`).join('\n')}`,
      })
    }
    const shared = config.mode === 'server' ? makeSharedRoutes(openapi) : []
    if (shared.length > 0) {
      return yield* new RouteConflictError({
        message: `cannot serve two operations at one method and path: oRPC routes each request to one procedure, and the handlers of the two could not be told apart; give the webhook another name in the document, or generate from one without it, then run again:\n${shared.map((route) => `  ${route}`).join('\n')}`,
      })
    }
    const hasOperations = makeOperations(openapi).length > 0
    if (config.output.endsWith('.ts')) {
      const base = process.cwd()
      const file = path.resolve(base, config.output)
      yield* writeSingleFile(openapi, config, file)
      if (config.client !== undefined && hasOperations) {
        yield* writeClient(config.client, file, base, config)
      }
      if (config.mode === 'contract' && config.template !== undefined) {
        const dir = path.resolve(base, config.template.output ?? 'src/handlers')
        yield* writeTemplate(openapi, config, { dir, contract: file, base })
      }
      return undefined
    }
    const layout = yield* resolvePackageRoots(resolveLayout(config))
    yield* writeComponents(openapi, config, layout)
    if (config.mode === 'server') return yield* writeServer(openapi, config, layout)
    yield* writeContract(openapi, config, layout)
    const { contract, handlersDir: dir, base } = layout
    if (contract === undefined) return undefined
    if (config.client !== undefined && hasOperations) {
      yield* writeClient(config.client, contract, base, layout)
    }
    if (dir !== undefined) yield* writeTemplate(openapi, config, { dir, contract, base })
    return undefined
  })
}

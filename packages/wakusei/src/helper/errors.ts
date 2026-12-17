import type { OperationInfo } from './operations.js'

/**
 * oRPC's `COMMON_ERROR_STATUSES` (`@orpc/client`, which `@orpc/server` and `@orpc/openapi`
 * export too): the status `OpenAPIHandler` answers each code with, and `OpenAPIGenerator`
 * documents it under, unless their `errorStatuses` option says otherwise. A code it does not
 * name answers 400.
 */
const COMMON_ERROR_STATUSES = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  PAYMENT_REQUIRED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_SUPPORTED: 405,
  NOT_ACCEPTABLE: 406,
  TIMEOUT: 408,
  CONFLICT: 409,
  GONE: 410,
  LENGTH_REQUIRED: 411,
  PRECONDITION_FAILED: 412,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  UNPROCESSABLE_CONTENT: 422,
  PRECONDITION_REQUIRED: 428,
  TOO_MANY_REQUESTS: 429,
  CLIENT_CLOSED_REQUEST: 499,
  INTERNAL_SERVER_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
}

/** The code of each status of {@link COMMON_ERROR_STATUSES}, which names each one once. */
const CODES: ReadonlyMap<number, string> = new Map(
  Object.entries(COMMON_ERROR_STATUSES).map(([code, status]) => [status, code]),
)

/**
 * The code oRPC answers with `status` (`NOT_FOUND` for 404), or `undefined` for a status none
 * of its codes answers with (423).
 */
export function getErrorCode(status: number) {
  return CODES.get(status)
}

/**
 * The 4xx and 5xx responses of `operations` that no code answers with, which have no typed
 * error: as `the 423 response of PUT /files/{id}`, for the run to say what it left out.
 */
export function makeSkippedErrorResponses(operations: readonly OperationInfo[]) {
  return operations.flatMap((operation) =>
    operation.errorResponses
      .filter((response) => getErrorCode(response.status) === undefined)
      .map(
        (response) =>
          `the ${response.status} response of ${operation.method.toUpperCase()} ${operation.path}`,
      ),
  )
}

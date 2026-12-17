import { Effect, FileSystem } from 'effect'

// Every function below reads `FileSystem` out of the environment, so a program that uses
// them provides Node's once at its boundary: the CLI through `NodeServices.layer`, the Vite
// plugin through `NodeFileSystem.layer`.

/** Removes a file. A path that is already gone is not an error. */
export function unlink(path: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.remove(path, { force: true })
  })
}

/** Creates the directory and its parents. An existing directory is not an error. */
export function mkdir(dir: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(dir, { recursive: true })
  })
}

/**
 * Whether a path exists. A path that cannot be checked — under a file, say — is taken as
 * absent rather than failing the caller.
 */
export function exists(path: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.exists(path).pipe(Effect.orElseSucceed(() => false))
  })
}

/**
 * Removes a directory that holds nothing, answering whether it did. One that still holds a
 * file, or does not exist, stays as it is.
 */
export function rmdirIfEmpty(dir: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (!(yield* exists(dir)) || (yield* readdir(dir)).length > 0) return false
    // Node removes a directory only when asked to recurse; it was just read as empty.
    yield* fs.remove(dir, { recursive: true, force: true })
    return true
  })
}

/** Entry names of a directory. A directory that does not exist reads as empty. */
export function readdir(dir: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const entries: readonly string[] = yield* fs.readDirectory(dir).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === 'NotFound',
        () => Effect.succeed<string[]>([]),
      ),
    )
    return entries
  })
}

/** Contents of a UTF-8 file, or `null` when the file does not exist. */
export function readFile(path: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.readFileString(path).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === 'NotFound',
        () => Effect.succeed(null),
      ),
    )
  })
}

/**
 * Writes a UTF-8 file, leaving it untouched when the contents already match.
 *
 * Skipping the identical write is what keeps the Vite plugin's own watcher from seeing a
 * change it just caused, so it is part of the contract, not an optimization. An
 * unreadable existing file falls through to the write rather than failing here.
 */
export function writeFile(path: string, content: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const existing = yield* fs.readFileString(path).pipe(Effect.orElseSucceed(() => null))
    if (existing === content) return
    yield* fs.writeFileString(path, content)
  })
}

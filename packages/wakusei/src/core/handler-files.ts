import path from 'node:path'

import { Data, Effect } from 'effect'

import { readdir, readFile } from '../file/index.js'
import type { OperationInfo } from '../helper/operations.js'
import { makeResourceName } from '../helper/operations.js'
import { isCarriedWhole, mergeProcedureBodies, procedureNames } from '../merge/index.js'

/**
 * A procedure of a second handler file cannot be carried into the file of its group without
 * one of the names it reads changing what it is: the run stops before it writes a file.
 */
export class HandlerMergeError extends Data.TaggedError('HandlerMergeError')<{
  readonly message: string
}> {}

/** The groups of the handlers directory and the file each is written to. */
export type HandlerFiles = {
  /** The operations of each group (a resource), by its name. */
  readonly groups: ReadonlyMap<string, readonly OperationInfo[]>
  /** The file of each group (see {@link matchHandlerFiles}). */
  readonly fileOf: ReadonlyMap<string, string>
  /** The handler files already in the directory, sorted, with their code. */
  readonly existing: ReadonlyMap<string, string>
}

/** A handler file name (as NFC) with case and every character that is no letter, mark or digit ignored. */
function makeFileKey(file: string) {
  return path
    .basename(file, '.ts')
    .normalize('NFC')
    .replaceAll(/[^\p{L}\p{M}\p{N}]/gu, '')
    .toLowerCase()
}

/** A file name as a case-insensitive filesystem compares it. */
function fold(file: string) {
  return file.normalize('NFC').toLowerCase()
}

/** The resource an existing handler file was written for, read from its base name. */
function makeFileResource(file: string) {
  return makeResourceName(`/${path.basename(file, '.ts')}`)
}

/**
 * The file of each group, no existing file (compared without case, as on a
 * case-insensitive filesystem) handed to two groups. Every group first takes a file named
 * `<name>.ts` in any case, then a file whose base name reads as the same resource
 * (`realTimeEvents.ts` or `real_time_events.ts` for `real-time-events`, `Index.ts` for
 * `index-resource`), then a file that differs only in case and separators; otherwise the
 * expected `<name>.ts` is written. A project whose files were written under another name keeps
 * them; nothing is renamed.
 */
function matchHandlerFiles(names: readonly string[], existing: readonly string[]) {
  const passes: readonly ((name: string, file: string) => boolean)[] = [
    (name, file) => fold(file) === fold(`${name}.ts`),
    (name, file) => makeFileResource(file) === name,
    (name, file) => makeFileKey(file) === makeFileKey(name),
  ]
  // Every group under the first pass, then every group under the second, and so on.
  const { resolved } = passes
    .flatMap((matches, index) => names.map((name) => ({ name, matches, isFirstPass: index === 0 })))
    .reduce(
      (acc, { name, matches, isFirstPass }) => {
        if (acc.resolved.has(name)) return acc
        const file = existing.find(
          (entry) => (isFirstPass || !acc.taken.has(fold(entry))) && matches(name, entry),
        )
        if (file === undefined) return acc
        return {
          resolved: new Map([...acc.resolved, [name, file]]),
          taken: new Set([...acc.taken, fold(file)]),
        }
      },
      {
        resolved: new Map<string, string>(),
        taken: new Set(names.map((name) => fold(`${name}.ts`))),
      },
    )
  return new Map(names.map((name) => [name, resolved.get(name) ?? `${name}.ts`]))
}

/** Reads the handlers directory and works out the file of every group. */
export function resolveHandlerFiles(
  dir: string,
  groups: ReadonlyMap<string, readonly OperationInfo[]>,
) {
  return Effect.gen(function* () {
    const names = (yield* readdir(dir))
      .filter((entry) => entry.endsWith('.ts') && entry !== 'index.ts')
      .toSorted()
    const codes = yield* Effect.forEach(names, (name) =>
      Effect.map(readFile(path.join(dir, name)), (code) => [name, code] as const),
    )
    const files: HandlerFiles = {
      groups,
      fileOf: matchHandlerFiles([...groups.keys()], names),
      existing: new Map(codes.flatMap(([name, code]) => (code === null ? [] : [[name, code]]))),
    }
    return files
  })
}

/**
 * Carries into the code of each group (`merged`, the generated code already merged with the
 * group's own file) what the user wrote for its procedures in other existing files, found by
 * name: a project whose files were written before kebab case can have two files of one group
 * (`userProfiles.ts` for `/userProfiles` and `user_profiles.ts` for `/user_profiles/{id}` are
 * both `user-profiles` in kebab case), and only one of them is the group's. The imports the
 * procedures use come with them (`mergeProcedureBodies`).
 *
 * Answers the code of each group, the procedures that could not be carried without a name
 * they read changing what it is (as `file → group file: what`), and the files no group takes
 * that must not be deleted: a
 * second file of a group, or one that holds a procedure of the document, that still holds
 * what was not carried: one that does not parse, one with a statement that is no procedure,
 * and one whose procedure the file of the group implements otherwise or could not take
 * because it does not parse (its merge keeps it as it is until it parses again). Every other
 * file no group takes is deleted. `retired` lists the statements the generator wrote before
 * and writes no more (see `mergeProcedureFile`), and `errorCodes` the codes of the errors it
 * writes for each procedure, by its name (see `generatedErrorCodes`).
 */
export function carryMovedProcedures(
  files: HandlerFiles,
  merged: ReadonlyMap<string, string>,
  managed: ReadonlySet<string>,
  retired: readonly string[] = [],
  errorCodes: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
) {
  const claimed = new Set(files.fileOf.values())
  const namesOf = new Map(
    [...files.existing].map(([file, code]) => [file, procedureNames(code)] as const),
  )
  const holds = (file: string, group: string) =>
    (files.groups.get(group) ?? []).some(
      (operation) => namesOf.get(file)?.has(operation.name) === true,
    )
  const carried = [...merged].map(([group, code]) => {
    const own = files.fileOf.get(group)
    // Each file is merged into what the one before left.
    const steps: {
      readonly file: string
      readonly result: ReturnType<typeof mergeProcedureBodies>
    }[] = []
    for (const [file, source] of files.existing) {
      if (file === own || !holds(file, group)) continue
      steps.push({
        file,
        result: mergeProcedureBodies(
          source,
          steps.at(-1)?.result.code ?? code,
          managed,
          retired,
          errorCodes,
        ),
      })
    }
    return {
      group,
      code: steps.at(-1)?.result.code ?? code,
      conflicts: steps.flatMap(({ file, result }) =>
        result.conflicts.map((conflict) => `${file} → ${own ?? `${group}.ts`}: ${conflict}`),
      ),
      moved: steps.flatMap(({ file, result }) => result.carried.map((name) => ({ file, name }))),
    }
  })
  const codes = new Map(carried.map((entry) => [entry.group, entry.code] as const))
  // The procedures carried out of each file, by their name there.
  const movedOut = Map.groupBy(
    carried.flatMap((entry) => entry.moved),
    (entry) => entry.file,
  )
  const groups = [...files.groups.keys()]
  const keys = new Set(groups.map(makeFileKey))
  const isOfGroup = (file: string) =>
    groups.includes(makeFileResource(file)) ||
    keys.has(makeFileKey(file)) ||
    groups.some((group) => holds(file, group))
  const kept = [...files.existing]
    .filter(([file]) => !claimed.has(file) && isOfGroup(file))
    .filter(
      ([file, code]) =>
        !isCarriedWhole(
          code,
          [...codes.values()],
          new Set((movedOut.get(file) ?? []).map((entry) => entry.name)),
          retired,
          errorCodes,
        ),
    )
    .map(([file]) => file)
  return { codes, kept, conflicts: carried.flatMap((entry) => entry.conflicts) }
}

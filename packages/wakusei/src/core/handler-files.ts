import path from 'node:path'

import { Effect } from 'effect'

import { readdir, readFile } from '../file/index.js'
import type { OperationInfo } from '../helper/operations.js'
import { makeResourceName } from '../helper/operations.js'
import { isCarriedWhole, mergeProcedureBodies, procedureNames } from '../merge/index.js'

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
  const taken = new Set(names.map((name) => fold(`${name}.ts`)))
  const resolved = new Map<string, string>()
  const passes: readonly ((name: string, file: string) => boolean)[] = [
    (name, file) => fold(file) === fold(`${name}.ts`),
    (name, file) => makeFileResource(file) === name,
    (name, file) => makeFileKey(file) === makeFileKey(name),
  ]
  for (const [index, matches] of passes.entries()) {
    for (const name of names) {
      if (resolved.has(name)) continue
      const file = existing.find(
        (entry) => (index === 0 || !taken.has(fold(entry))) && matches(name, entry),
      )
      if (file === undefined) continue
      resolved.set(name, file)
      taken.add(fold(file))
    }
  }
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
 * Answers the code of each group and the files no group takes that must not be deleted: a
 * second file of a group, or one that holds a procedure of the document, that still holds
 * what was not carried: one that does not parse, one with a statement that is no procedure,
 * and one whose procedure the file of the group implements otherwise or could not take
 * because it does not parse (its merge keeps it as it is until it parses again). Every other
 * file no group takes is deleted.
 */
export function carryMovedProcedures(
  files: HandlerFiles,
  merged: ReadonlyMap<string, string>,
  managed: ReadonlySet<string>,
) {
  const claimed = new Set(files.fileOf.values())
  const namesOf = new Map(
    [...files.existing].map(([file, code]) => [file, procedureNames(code)] as const),
  )
  const holds = (file: string, group: string) =>
    (files.groups.get(group) ?? []).some(
      (operation) => namesOf.get(file)?.has(operation.name) === true,
    )
  const codes = new Map(
    [...merged].map(([group, code]) => {
      const own = files.fileOf.get(group)
      const carried = [...files.existing]
        .filter(([file]) => file !== own && holds(file, group))
        .reduce((result, [, source]) => mergeProcedureBodies(source, result, managed), code)
      return [group, carried] as const
    }),
  )
  const groups = [...files.groups.keys()]
  const keys = new Set(groups.map(makeFileKey))
  const isOfGroup = (file: string) =>
    groups.includes(makeFileResource(file)) ||
    keys.has(makeFileKey(file)) ||
    groups.some((group) => holds(file, group))
  const kept = [...files.existing]
    .filter(([file]) => !claimed.has(file) && isOfGroup(file))
    .filter(([, code]) => !isCarriedWhole(code, [...codes.values()]))
    .map(([file]) => file)
  return { codes, kept }
}

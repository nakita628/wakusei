import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

/**
 * Every case under `cases/`, as `{ name, dir }`, sorted by name. A case is a directory
 * holding a `wakusei.config.ts`; a `tsconfig.json` opts it into the type check of
 * `__generated__/<name>`, what the CLI wrote.
 */
export function listCases(testRoot) {
  return readdirSync(path.join(testRoot, 'cases'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, dir: path.join(testRoot, 'cases', entry.name) }))
    .filter(({ dir }) => existsSync(path.join(dir, 'wakusei.config.ts')))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

/** The cases that carry a `tsconfig.json`, so `tsc -p` can compile their output. */
export function listTypecheckedCases(testRoot) {
  return listCases(testRoot).filter(({ dir }) => existsSync(path.join(dir, 'tsconfig.json')))
}

/**
 * The cases whose `expected/` is the golden copy of `__generated__/<name>`: every case but
 * `vite-plugin`, whose output `runtime/vite-plugin.test.ts` deletes and has the plugin write
 * again while the suite runs.
 */
export function listGoldenCases(testRoot) {
  return listCases(testRoot).filter(({ name }) => name !== 'vite-plugin')
}

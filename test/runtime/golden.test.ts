// Every case's output, byte for byte.
//
// `scripts/generate.mjs` (the suite's global setup) copies the `overlay/` of a case, the
// handler files a user already wrote, to __generated__/<name> and runs the packaged CLI on
// the case. This file holds that tree to the golden copy committed as cases/<name>/expected:
// the same set of files, and the same contents, formatting included. A change in generated
// output — a different import order, a renamed identifier, a handler body the merge dropped
// — fails here, in the file that changed, with a diff of the generated source.
//
// To accept a change on purpose, read the diff, decide the new output is right, and run
// `pnpm -F @wakusei/test update-expected`, which regenerates and copies __generated__ over
// expected/. The commit then shows the generator's change as a change in its output.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import { listGoldenCases } from '../scripts/cases.mjs'

const testRoot = path.resolve(import.meta.dirname, '..')

/** Every file under `dir`, as POSIX paths relative to it, sorted. */
function listFiles(dir: string): readonly string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'),
    )
    .sort()
}

const cases: readonly { readonly name: string; readonly dir: string }[] = listGoldenCases(testRoot)

describe.each(cases)('$name', ({ name, dir }) => {
  const expected = path.join(dir, 'expected')
  const generated = path.join(testRoot, '__generated__', name)
  const files = listFiles(expected)

  it('writes the expected set of files', () => {
    expect(listFiles(generated)).toStrictEqual(files)
  })

  it.each(files)('%s', (file) => {
    expect(readFileSync(path.join(generated, file), 'utf8')).toBe(
      readFileSync(path.join(expected, file), 'utf8'),
    )
  })
})

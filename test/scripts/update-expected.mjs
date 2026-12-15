import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'

import { listGoldenCases } from './cases.mjs'
import { copyTree } from './copy.mjs'

/**
 * Accepts the current output as the golden copy: replaces every `cases/<name>/expected`
 * with `__generated__/<name>` as `generate.mjs` last wrote it.
 *
 * Run it only after reading the diff `runtime/golden.test.ts` reported and deciding the new
 * output is right; what it writes is what the next run will hold the generator to.
 */
const testRoot = path.resolve(import.meta.dirname, '..')
const cases = listGoldenCases(testRoot)
for (const { name, dir } of cases) {
  const generated = path.join(testRoot, '__generated__', name)
  if (!existsSync(generated)) {
    process.stderr.write(`missing ${generated} — run scripts/generate.mjs first\n`)
    process.exit(1)
  }
  const expected = path.join(dir, 'expected')
  rmSync(expected, { recursive: true, force: true })
  copyTree(generated, expected)
}
process.stdout.write(`updated expected output of ${cases.length} cases\n`)

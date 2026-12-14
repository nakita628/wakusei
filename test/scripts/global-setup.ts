import { spawnSync } from 'node:child_process'
import path from 'node:path'

/** Regenerates every case before the runtime suite reads what the CLI wrote. */
export default function setup() {
  const dir = import.meta.dirname
  const result = spawnSync(process.execPath, [path.join(dir, 'generate.mjs')], {
    stdio: 'inherit',
  })
  if (result.status !== 0) {
    throw new Error('wakusei code generation failed. Build the CLI first: vp run wakusei#build')
  }
}

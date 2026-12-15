import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { WriteOptions } from '../context/index.js'
import { FormatError } from '../format/index.js'
import { emit } from './index.js'

const dirs: string[] = []

function tmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakusei-emit-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('emit', () => {
  it('formats the code and writes it, creating the directory', async () => {
    const dir = path.join(tmpDir(), 'a', 'b')
    await Effect.runPromise(
      Effect.provide(emit('const x = "1";', path.join(dir, 'out.ts')), NodeFileSystem.layer),
    )
    expect(fs.readFileSync(path.join(dir, 'out.ts'), 'utf8')).toBe("const x = '1'\n")
  })

  it('formats with the `format` of the WriteOptions of the run', async () => {
    const dir = tmpDir()
    await Effect.runPromise(
      Effect.provide(
        emit('const x = "1"', path.join(dir, 'out.ts')).pipe(
          Effect.provideService(WriteOptions, { format: { semi: true } }),
        ),
        NodeFileSystem.layer,
      ),
    )
    expect(fs.readFileSync(path.join(dir, 'out.ts'), 'utf8')).toBe("const x = '1';\n")
  })

  it('fails with FormatError and writes nothing for invalid code', async () => {
    const dir = tmpDir()
    const error = await Effect.runPromise(
      Effect.flip(
        Effect.provide(emit('const = ;', path.join(dir, 'out.ts')), NodeFileSystem.layer),
      ),
    )
    expect(error).toStrictEqual(new FormatError({ message: 'Unexpected token' }))
    expect(fs.existsSync(path.join(dir, 'out.ts'))).toBe(false)
  })
})

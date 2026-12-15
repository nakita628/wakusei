import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { mkdir, readdir, readFile, unlink, writeFile } from './index.js'

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wakusei-file-'))
const dir = path.join(base, 'work')

beforeEach(() => {
  fs.mkdirSync(dir, { recursive: true })
})

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('mkdir', () => {
  it('creates nested directories and accepts an existing one', async () => {
    const deep = path.join(dir, 'a', 'b')
    await Effect.runPromise(Effect.provide(mkdir(deep), NodeFileSystem.layer))
    await Effect.runPromise(Effect.provide(mkdir(deep), NodeFileSystem.layer))
    expect(fs.statSync(deep).isDirectory()).toBe(true)
  })

  it('fails when a file is in the way', async () => {
    fs.writeFileSync(path.join(dir, 'file'), '')
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(mkdir(path.join(dir, 'file', 'sub')), NodeFileSystem.layer)),
    )
    expect(error._tag).toBe('PlatformError')
  })
})

describe('readdir', () => {
  it('lists entry names', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), '')
    fs.writeFileSync(path.join(dir, 'b.ts'), '')
    expect(
      [...(await Effect.runPromise(Effect.provide(readdir(dir), NodeFileSystem.layer)))].toSorted(),
    ).toStrictEqual(['a.ts', 'b.ts'])
  })

  // Every caller treats "the directory is not there yet" as "nothing in it".
  it('reads a missing directory as empty', async () => {
    await expect(
      Effect.runPromise(Effect.provide(readdir(path.join(dir, 'missing')), NodeFileSystem.layer)),
    ).resolves.toStrictEqual([])
  })
})

describe('readFile', () => {
  it('reads UTF-8 contents', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), 'const a = 1\n')
    await expect(
      Effect.runPromise(Effect.provide(readFile(path.join(dir, 'a.ts')), NodeFileSystem.layer)),
    ).resolves.toBe('const a = 1\n')
  })

  it('reads a missing file as null', async () => {
    await expect(
      Effect.runPromise(
        Effect.provide(readFile(path.join(dir, 'missing.ts')), NodeFileSystem.layer),
      ),
    ).resolves.toBeNull()
  })

  it('fails on a directory', async () => {
    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(readFile(dir), NodeFileSystem.layer)),
    )
    expect(error._tag).toBe('PlatformError')
  })
})

describe('writeFile', () => {
  it('writes the contents', async () => {
    const file = path.join(dir, 'out.ts')
    await Effect.runPromise(Effect.provide(writeFile(file, 'x'), NodeFileSystem.layer))
    expect(fs.readFileSync(file, 'utf8')).toBe('x')
  })

  // An identical write is skipped so the Vite plugin's watcher does not see its own output.
  it('leaves an identical file untouched', async () => {
    const file = path.join(dir, 'out.ts')
    fs.writeFileSync(file, 'x')
    const past = new Date('2020-01-01')
    fs.utimesSync(file, past, past)
    await Effect.runPromise(Effect.provide(writeFile(file, 'x'), NodeFileSystem.layer))
    expect(fs.statSync(file).mtime.getTime()).toBe(past.getTime())
  })
})

describe('unlink', () => {
  it('removes a file and accepts a missing one', async () => {
    const file = path.join(dir, 'gone.ts')
    fs.writeFileSync(file, '')
    await Effect.runPromise(Effect.provide(unlink(file), NodeFileSystem.layer))
    await Effect.runPromise(Effect.provide(unlink(file), NodeFileSystem.layer))
    expect(fs.existsSync(file)).toBe(false)
  })
})

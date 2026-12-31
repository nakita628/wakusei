// The Vite plugin in a real Vite dev server: it loads cases/vite-plugin/wakusei.config.ts and
// generates on startup. The plugin reads the config from the working directory, which is why
// the suite runs with pool 'forks'.
import { existsSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { createServer } from 'vite'
import { afterAll, describe, expect, it, vi } from 'vite-plus/test'
import { wakuseiVite } from 'wakusei/vite-plugin'

const testRoot = path.resolve(import.meta.dirname, '..')
const caseDir = path.join(testRoot, 'cases', 'vite-plugin')
const outDir = path.join(testRoot, '__generated__', 'vite-plugin')
const handlersIndex = path.join(outDir, 'src', 'handlers', 'index.ts')
const originalCwd = process.cwd()

afterAll(() => {
  process.chdir(originalCwd)
})

describe('wakuseiVite in a Vite dev server', () => {
  it('generates from the config when the dev server starts', async () => {
    process.chdir(caseDir)
    rmSync(outDir, { recursive: true, force: true })

    const server = await createServer({
      root: caseDir,
      configFile: false,
      logLevel: 'silent',
      server: { middlewareMode: true },
      plugins: [wakuseiVite()],
    })
    try {
      await vi.waitFor(
        () => {
          expect(existsSync(handlersIndex)).toBe(true)
          // The barrel exists from the moment it is opened: wait for what is written into it.
          expect(readFileSync(handlersIndex, 'utf8')).toBe(
            "export * from './me'\nexport * from './post-published'\nexport * from './posts'\nexport * from './search'\nexport * from './subscriptions'\nexport * from './tree'\nexport * from './users'\n",
          )
        },
        { timeout: 60_000 },
      )
    } finally {
      await server.close()
    }
  })
})

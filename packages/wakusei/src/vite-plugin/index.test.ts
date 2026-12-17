import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { wakuseiVite } from './index.js'

type MockServer = {
  watcher: {
    add: (paths: string | readonly string[]) => void
    on: (event: 'all', callback: (eventType: string, filePath: string) => void) => void
  }
  ws: { send: (payload: { type: string }) => void }
  pluginContainer: { resolveId: (moduleId: string) => Promise<{ id: string } | null> }
  moduleGraph: {
    invalidateModule: (module: { id?: string } | null) => void
    invalidateAll: () => void
    getModuleById: (moduleId: string) => { id?: string } | null
  }
  ssrLoadModule: (moduleId: string) => Promise<{ [k: string]: unknown }>
}

const SPEC = `openapi: 3.1.0
info: { title: Posts, version: 1.0.0 }
paths:
  /posts:
    get:
      responses:
        '200': { description: OK }
components:
  schemas:
    Post: { type: object, properties: { id: { type: integer } } }
    Draft: { type: object, properties: { title: { type: string } } }
`

function createMockServer(config: unknown) {
  const addedPaths: string[] = []
  const sentMessages: unknown[] = []
  const watcherCallbacks: ((eventType: string, filePath: string) => void)[] = []
  const state = { config }
  const server: MockServer = {
    watcher: {
      add: (paths) => {
        addedPaths.push(...[paths].flat())
      },
      on: (_event, callback) => {
        watcherCallbacks.push(callback)
      },
    },
    ws: {
      send: (payload) => {
        sentMessages.push(payload)
      },
    },
    pluginContainer: {
      resolveId: vi.fn<(moduleId: string) => Promise<{ id: string } | null>>(() =>
        Promise.resolve(null),
      ),
    },
    moduleGraph: {
      getModuleById: vi.fn<(moduleId: string) => { id?: string } | null>(() => null),
      invalidateAll: vi.fn<() => void>(),
      invalidateModule: vi.fn<(module: { id?: string } | null) => void>(),
    },
    ssrLoadModule: vi.fn<(moduleId: string) => Promise<{ [k: string]: unknown }>>(() =>
      Promise.resolve({ default: state.config }),
    ),
  }
  return { server, addedPaths, sentMessages, watcherCallbacks, state }
}

const base = { input: 'openapi.yaml', mode: 'server', output: '.' }

/** The config of `base` with its schemas split into `output`. */
function split(output: string) {
  return { ...base, components: { schemas: { output, split: true } } }
}

/** The files under `dir`, as paths relative to it, in order. */
function listFiles(dir: string) {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((entry) => fs.statSync(path.join(dir, entry)).isFile())
    .map((entry) => entry.replaceAll('\\', '/'))
    .toSorted()
}

/**
 * Waits for the plugin's background work. A real generation can take seconds when the suite
 * runs in parallel on a busy machine, and `vi.waitFor` gives up after one second by default.
 */
function eventually(assertion: () => void) {
  return vi.waitFor(assertion, { timeout: 20_000 })
}
const originalCwd = process.cwd()
const dirs: string[] = []

beforeEach(() => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wakusei-vite-')))
  dirs.push(dir)
  process.chdir(dir)
  fs.writeFileSync('openapi.yaml', SPEC)
})

afterEach(() => {
  process.chdir(originalCwd)
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('wakuseiVite', { timeout: 30_000 }, () => {
  it('is a dev-only plugin whose buildStart does nothing', async () => {
    const plugin = wakuseiVite()
    expect(plugin.name).toBe('wakusei-vite')
    await expect(plugin.buildStart()).resolves.toBeUndefined()
  })

  it('keeps the config file out of HMR, and nothing else', () => {
    const plugin = wakuseiVite()
    const { server } = createMockServer(base)
    expect(
      plugin.handleHotUpdate({ file: path.join(process.cwd(), 'src/app.ts'), server }),
    ).toBeUndefined()
    expect(
      plugin.handleHotUpdate({ file: path.join(process.cwd(), 'wakusei.config.ts'), server }),
    ).toStrictEqual([])
  })

  it('reloads and regenerates once for one config save, however many events Vite sends', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server, sentMessages, watcherCallbacks } = createMockServer(base)
    plugin.configureServer(server)
    await eventually(() => {
      expect(sentMessages).toHaveLength(1)
    })

    // One save as Vite reports it: an editor that writes twice, then the HMR hook.
    const configFile = path.resolve('wakusei.config.ts')
    for (const onChange of watcherCallbacks) onChange('change', configFile)
    for (const onChange of watcherCallbacks) onChange('change', configFile)
    expect(plugin.handleHotUpdate({ file: configFile, server })).toStrictEqual([])
    await eventually(() => {
      expect(sentMessages).toHaveLength(2)
    })

    expect(server.ssrLoadModule).toHaveBeenCalledTimes(2)
    expect(log.mock.calls).toStrictEqual([
      ['🪐 wakusei'],
      ['✅ wakusei: generated successfully'],
      ['🪐 wakusei'],
      ['✅ wakusei: generated successfully'],
    ])
  })

  it('logs each operation it skips, after the generation', async () => {
    fs.writeFileSync(
      'openapi.yaml',
      SPEC.replace(
        'components:',
        `    options:
      responses:
        '204': { description: Allowed methods }
components:`,
      ),
    )
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server, sentMessages } = createMockServer(base)
    plugin.configureServer(server)

    await eventually(() => {
      expect(sentMessages).toStrictEqual([{ type: 'full-reload' }])
    })
    expect(log.mock.calls).toStrictEqual([
      ['🪐 wakusei'],
      ['✅ wakusei: generated successfully'],
      ['⚠️ wakusei: skipped OPTIONS /posts, which an oRPC route cannot declare'],
    ])
  })

  it('loads the config, watches it and its input documents, generates and reloads', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server, addedPaths, sentMessages, watcherCallbacks } = createMockServer(base)
    plugin.configureServer(server)

    await eventually(() => {
      expect(sentMessages).toStrictEqual([{ type: 'full-reload' }])
    })
    const cwd = process.cwd()
    expect(addedPaths).toStrictEqual([
      path.join(cwd, 'wakusei.config.ts'),
      path.join(cwd, 'openapi.yaml'),
      path.join(cwd, '**/*.yaml'),
      path.join(cwd, '**/*.yml'),
      path.join(cwd, '**/*.json'),
      path.join(cwd, '**/*.tsp'),
    ])
    expect(watcherCallbacks).toHaveLength(1)
    // The query is the time of the load, which is what makes Vite read the file again.
    expect(vi.mocked(server.ssrLoadModule).mock.calls[0]?.[0].replace(/\d+$/u, '<time>')).toBe(
      `${path.join(cwd, 'wakusei.config.ts')}?t=<time>`,
    )
    expect(server.moduleGraph.invalidateAll).toHaveBeenCalledOnce()
    expect(log.mock.calls).toStrictEqual([['🪐 wakusei'], ['✅ wakusei: generated successfully']])
    expect(fs.existsSync('src/handlers/posts.ts')).toBe(true)
  })

  it('invalidates the cached config module when Vite resolves it', async () => {
    vi.spyOn(console, 'log').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server, sentMessages } = createMockServer(base)
    const moduleNode = { id: '/resolved/wakusei.config.ts' }
    server.pluginContainer.resolveId = () => Promise.resolve({ id: moduleNode.id })
    server.moduleGraph.getModuleById = () => moduleNode
    plugin.configureServer(server)

    await eventually(() => {
      expect(sentMessages).toHaveLength(1)
    })
    expect(server.moduleGraph.invalidateModule).toHaveBeenCalledWith(moduleNode)
    expect(server.moduleGraph.invalidateAll).not.toHaveBeenCalled()
  })

  it.each([
    [
      'an invalid config',
      { input: 'openapi.yaml', mode: 'server' },
      '❌ wakusei config: Invalid config: output: Missing key',
    ],
    ['a config that is not an object', 42, '❌ wakusei config: Config must export default object'],
  ])('reports %s and generates nothing', async (_, config, message) => {
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server, sentMessages } = createMockServer(config)
    plugin.configureServer(server)

    await eventually(() => {
      expect(error.mock.calls).toStrictEqual([[message]])
    })
    expect(sentMessages).toStrictEqual([])
    expect(fs.existsSync('src')).toBe(false)
  })

  it('reports a module that fails to load', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server } = createMockServer(base)
    server.ssrLoadModule = () => Promise.reject(new Error('module load failed'))
    plugin.configureServer(server)

    await eventually(() => {
      expect(error.mock.calls).toStrictEqual([['❌ wakusei config: module load failed']])
    })
  })

  it('keeps hand-written handler bodies when the spec changes', async () => {
    vi.spyOn(console, 'log').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server, sentMessages, watcherCallbacks } = createMockServer(base)
    plugin.configureServer(server)
    await eventually(() => {
      expect(sentMessages).toHaveLength(1)
    })
    const handler = 'src/handlers/posts.ts'
    fs.writeFileSync(
      handler,
      fs
        .readFileSync(handler, 'utf8')
        .replace(
          ".handler(async () => {\n  throw new ORPCError('NOT_IMPLEMENTED')\n})",
          '.handler(async () => {\n  return []\n})',
        ),
    )

    for (const onChange of watcherCallbacks) onChange('change', path.resolve('openapi.yaml'))
    await eventually(() => {
      expect(sentMessages).toHaveLength(2)
    })

    expect(fs.readFileSync(handler, 'utf8')).toBe(`import { os } from '@orpc/server'
import { openapi } from '@orpc/openapi'

export const getPosts = os.meta(openapi({ method: 'GET', path: '/posts' })).handler(async () => {
  return []
})
`)
  })

  it('keeps the files it did not write in a split directory, and removes the module of a schema the spec dropped', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined)
    fs.mkdirSync('src/schemas/extra', { recursive: true })
    fs.writeFileSync('src/schemas/custom-refinements.ts', 'export const refine = 1\n')
    fs.writeFileSync('src/schemas/extra/keep.ts', 'export const keep = 1\n')
    const plugin = wakuseiVite()
    const { server, sentMessages, watcherCallbacks } = createMockServer({
      ...base,
      components: { schemas: { output: 'src/schemas', split: true } },
    })
    plugin.configureServer(server)
    await eventually(() => {
      expect(sentMessages).toHaveLength(1)
    })
    expect(listFiles('src/schemas')).toStrictEqual([
      'custom-refinements.ts',
      'draft.ts',
      'extra/keep.ts',
      'index.ts',
      'post.ts',
    ])

    fs.writeFileSync('openapi.yaml', SPEC.replace('Draft:', 'Note:'))
    for (const onChange of watcherCallbacks) onChange('change', path.resolve('openapi.yaml'))
    await eventually(() => {
      expect(sentMessages).toHaveLength(2)
    })

    expect(listFiles('src/schemas')).toStrictEqual([
      'custom-refinements.ts',
      'extra/keep.ts',
      'index.ts',
      'note.ts',
      'post.ts',
    ])
    expect(log.mock.calls).toStrictEqual([
      ['🪐 wakusei'],
      ['✅ wakusei: generated successfully'],
      ['🪐 wakusei'],
      ['✅ wakusei: generated successfully'],
    ])
  })

  it('removes only the files it wrote from a split directory the edited config moves away from', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined)
    fs.mkdirSync('src/models/extra', { recursive: true })
    fs.writeFileSync('src/models/custom-refinements.ts', 'export const refine = 1\n')
    fs.writeFileSync('src/models/extra/keep.ts', 'export const keep = 1\n')
    const plugin = wakuseiVite()
    const { server, sentMessages, watcherCallbacks, state } = createMockServer(split('src/models'))
    plugin.configureServer(server)
    await eventually(() => {
      expect(sentMessages).toHaveLength(1)
    })

    state.config = split('src/schemas')
    for (const onChange of watcherCallbacks) onChange('change', path.resolve('wakusei.config.ts'))
    await eventually(() => {
      expect(sentMessages).toHaveLength(2)
    })
    expect(listFiles('src/models')).toStrictEqual(['custom-refinements.ts', 'extra/keep.ts'])
    expect(listFiles('src/schemas')).toStrictEqual(['draft.ts', 'index.ts', 'post.ts'])

    // A directory that held only what the plugin wrote goes with it.
    state.config = split('src/models')
    for (const onChange of watcherCallbacks) onChange('change', path.resolve('wakusei.config.ts'))
    await eventually(() => {
      expect(sentMessages).toHaveLength(3)
    })
    expect(fs.existsSync('src/schemas')).toBe(false)
    expect(log.mock.calls.filter(([line]) => String(line).startsWith('🧹'))).toStrictEqual([
      [`🧹 cleanup: ${path.resolve('src/models')}`],
      [`🧹 cleanup: ${path.resolve('src/schemas')}`],
    ])
  })

  it('removes outputs the edited config no longer names', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined)
    const plugin = wakuseiVite()
    const { server, sentMessages, watcherCallbacks, state } = createMockServer({
      ...base,
      components: { output: 'src/components/api.ts' },
    })
    plugin.configureServer(server)
    await eventually(() => {
      expect(sentMessages).toHaveLength(1)
    })
    expect(fs.existsSync('src/components/api.ts')).toBe(true)

    state.config = base
    for (const onChange of watcherCallbacks) onChange('change', path.resolve('wakusei.config.ts'))
    await eventually(() => {
      expect(sentMessages).toHaveLength(2)
    })

    expect(fs.readdirSync('src/components')).toStrictEqual(['index.ts'])
    expect(log.mock.calls).toStrictEqual([
      ['🪐 wakusei'],
      ['✅ wakusei: generated successfully'],
      [`🧹 cleanup: ${path.resolve('src/components/api.ts')}`],
      ['🪐 wakusei'],
      ['✅ wakusei: generated successfully'],
    ])
  })
})

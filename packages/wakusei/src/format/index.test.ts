import { Effect } from 'effect'
import { describe, expect, it } from 'vite-plus/test'

import { fmt, FormatError } from './index.js'

describe('fmt', () => {
  it('formats with the defaults (printWidth 100, single quotes, no semicolons)', async () => {
    await expect(Effect.runPromise(fmt('const x = "hello";'))).resolves.toBe("const x = 'hello'\n")
  })

  it('formats with the config it is given over the defaults', async () => {
    const result = await Effect.runPromise(fmt('const x = "hello"', { semi: true }))
    expect(result).toBe("const x = 'hello';\n")
  })

  it('fails with FormatError on source oxfmt cannot parse', async () => {
    await expect(Effect.runPromise(Effect.flip(fmt('const = ;')))).resolves.toStrictEqual(
      new FormatError({ message: 'Unexpected token' }),
    )
  })
})

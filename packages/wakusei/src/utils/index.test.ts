import { describe, expect, it, vi } from 'vite-plus/test'

import { debounce } from './index.js'

describe('debounce', () => {
  it('calls back once, the delay after the last call', () => {
    vi.useFakeTimers()
    const callback = vi.fn<() => void>()
    const debounced = debounce(100, callback)
    debounced()
    vi.advanceTimersByTime(60)
    debounced()
    vi.advanceTimersByTime(60)
    expect(callback).toHaveBeenCalledTimes(0)
    vi.advanceTimersByTime(40)
    expect(callback).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
})

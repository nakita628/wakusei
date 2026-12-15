// Functions that stand alone: each takes its input and returns its output, and depends on no
// import, no constant of the module and no other function. One that needs any of them belongs
// in `helper/`. `custom/utils-self-contained` (lint/custom.js) holds the module to that.
/** A function that calls `callback` once, `delayMs` after the last time it was called. */
export function debounce(delayMs: number, callback: () => void) {
  const pending: { timer: ReturnType<typeof setTimeout> | undefined } = { timer: undefined }
  return () => {
    clearTimeout(pending.timer)
    pending.timer = setTimeout(callback, delayMs)
  }
}

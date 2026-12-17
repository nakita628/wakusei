import { implement } from '@orpc/server'
import { contract } from './contract.js'

// The handler files import `os` from this module: load them here with `import()`, as a
// static import would run them before `os` is defined.
export const os = implement(contract)

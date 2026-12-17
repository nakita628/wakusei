import { implement } from '@orpc/server'
import { contract } from './contract.js'

export const os = implement(contract)

import { implement } from '@orpc/server'
import { contract } from '../contract'

const os = implement(contract)

export const getTree = os.getTree.handler(async () => {
  return { children: [{ children: [] }, {}] }
})

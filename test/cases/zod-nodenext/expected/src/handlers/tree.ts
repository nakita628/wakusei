import { os } from '../index.js'

export const getTree = os.getTree.handler(async () => {
  return { children: [{ children: [] }, {}] }
})

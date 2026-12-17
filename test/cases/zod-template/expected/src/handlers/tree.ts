import { os } from '..'

export const getTree = os.getTree.handler(async () => {
  return { children: [{ children: [] }, {}] }
})

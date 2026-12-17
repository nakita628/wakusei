import { os } from '../index.js'

export const postSubscriptions = os.postSubscriptions.handler(async ({ input }) => {
  return { email: input.email, weekly: input.weekly ?? false }
})

import { os } from '../index.js'

export const getMe = os.getMe.handler(async ({ input }) => {
  return { user: { id: input.headers['x-user-id'] } }
})

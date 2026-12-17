// See posts.ts: bodies only, merged into the regenerated procedures.

// A header parameter, read under its lower-case name as oRPC reads it.
export const getMe = os.handler(async ({ input }) => {
  return { user: { id: input.headers['x-user-id'] } }
})

// See posts.ts: bodies only, merged into the regenerated procedures.

// A URL-encoded form: its values are read from their text (`weekly=true`).
export const postSubscriptions = os.handler(async ({ input }) => {
  return { email: input.email, weekly: input.weekly ?? false }
})

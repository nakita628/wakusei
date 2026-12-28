// Handler bodies a user wrote before regenerating. Here only the `.handler(...)` bodies matter
// (users.ts adds a helper and the import it reads): wakusei merges them into the
// regenerated procedures, which is part of what the cases that copy this overlay check. On
// its own this file is not valid (`os` is the generated chain's), so it is left out of lint
// and typecheck; the merged result is checked instead. A procedure with no body here, such as
// `headPostsPostId`, stays the generated stub, whose body is empty: it has no output, so it
// type-checks and answers its success status.

export const getPosts = os.handler(async ({ input }) => {
  return [{ id: input.limit ?? 1, title: 'post', status: input.status ?? 'draft' }]
})

export const postPosts = os.handler(async ({ input }) => {
  return { id: 1, title: input.title, status: 'draft' }
})

// The document's 404, thrown through the typed constructor the generated `.errors()` gives.
export const getPostsPostId = os.handler(async ({ input, errors }) => {
  if (input.postId > 100) throw errors.NOT_FOUND({ data: { message: `No post ${input.postId}` } })
  return {
    id: input.postId,
    title: 'post',
    status: 'published',
    replies: [{ id: input.postId + 1, title: 'reply', status: 'draft' }],
    author: { name: 'author', posts: [] },
  }
})

export const putPostsPostId = os.handler(async ({ input }) => {
  return { id: input.postId, title: input.title ?? 'untitled', status: 'draft' }
})

export const deletePostsPostId = os.handler(async () => {
  return undefined
})

// A body whose properties are checked together stays apart from the path parameter.
export const patchPostsPostId = os.handler(async ({ input }) => {
  return {
    id: input.params.postId,
    title: input.body.title ?? 'untitled',
    status: input.body.status ?? 'draft',
  }
})

// Two documented 2xx answers: the handler picks the status, and 201 comes with its Location.
export const postPostsPostIdLikes = os.handler(async ({ input }) => {
  return { status: 201, headers: { location: `/posts/${input.postId}/likes` }, body: { count: 1 } }
})

// A multipart form: the File arrives as it was sent, next to the path parameter.
export const postPostsPostIdAttachments = os.handler(async ({ input }) => {
  return {
    name: input.file.name,
    size: input.file.size,
    ...(input.caption === undefined ? {} : { caption: input.caption }),
  }
})

// A body that requires a key it has no property for stays apart from the path parameter: the
// key arrives with its value, `null` included.
export const postPostsPostIdEvents = os.handler(async ({ input }) => {
  return {
    postId: input.params.postId,
    payload: input.body.payload,
    ...(input.body.note === undefined ? {} : { note: input.body.note }),
  }
})

// Values that arrive as text under the name of a component arrive here read, as numbers. The
// response header is given as the text it travels as.
export const getPostsPostIdComments = os.handler(async ({ input }) => {
  const depth = input.headers?.['x-depth']
  return {
    status: 200,
    headers: { 'x-rate-limit': '60' },
    body: {
      postId: input.params.postId,
      count: input.query.count,
      ...(depth === undefined ? {} : { depth }),
    },
  }
})

// The component of the body extends another through a `$ref`: the properties of both arrive.
export const postPostsPostIdRevisions = os.handler(async ({ input }) => {
  return { postId: input.params.postId, title: input.body.title, reason: input.body.reason }
})

// An expression body: the whole argument of `.handler(...)` is the user's, not only a block.
export const putPostsPostIdRatings = os.handler(async ({ input }) =>
  input.query?.replace === true ? input.body : [input.params.postId, ...input.body],
)

import { defineConfig } from 'wakusei'

// One file holds the contract. `template.output` is taken from the working directory, the
// case's own, so it points into the generated tree; the stubs import the contract from api.ts.
export default defineConfig({
  input: '../../specs/blog.yaml',
  mode: 'contract',
  output: '../../__generated__/zod-single/api.ts',
  schema: 'zod',
  template: { output: '../../__generated__/zod-single/src/handlers' },
})

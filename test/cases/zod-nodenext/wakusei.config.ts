import { defineConfig } from 'wakusei'

// Relative imports with `.js`, as `module: "NodeNext"` reads them (see tsconfig.json): the
// barrels, the imports between split schema files, and the contract import of the stubs and
// of the client. There is no overlay, so every handler is the stub that answers 501.
export default defineConfig({
  input: '../../specs/blog.yaml',
  mode: 'contract',
  output: '../../__generated__/zod-nodenext',
  schema: 'zod',
  importExtension: '.js',
  components: { schemas: { output: 'src/schemas', split: true } },
  template: {},
  client: {},
})

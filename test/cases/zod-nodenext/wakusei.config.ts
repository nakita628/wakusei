import { defineConfig } from 'wakusei'

// Relative imports with `.js`, as `module: "NodeNext"` reads them (see tsconfig.json): the
// barrels, the imports between split schema files, the contract import of src/index.ts and of
// the client, and the import of `os` in the handler files, whose bodies are the shared overlay's.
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

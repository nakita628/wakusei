import { defineConfig } from 'wakusei'

export default defineConfig({
  input: 'main.tsp',
  mode: 'contract',
  output: '.',
  prefix: '/api',
  pathAlias: '@/',
  // `src/components` holds the React components: the OpenAPI ones go with the API.
  components: { output: 'src/api/components/index.ts' },
  template: { output: 'src/api/handlers' },
  client: { 'tanstack-query': true },
  format: { printWidth: 100, singleQuote: true, semi: false, experimentalSortImports: {} },
})

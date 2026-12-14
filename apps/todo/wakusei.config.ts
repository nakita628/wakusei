import { defineConfig } from 'wakusei'

export default defineConfig({
  input: 'main.tsp',
  mode: 'contract',
  output: '.',
  prefix: '/api',
  pathAlias: '@/',
  template: { output: 'src/api/handlers' },
  client: { 'tanstack-query': true },
  format: { printWidth: 100, singleQuote: true, semi: false, experimentalSortImports: {} },
})

import { defineConfig } from 'wakusei'

export default defineConfig({
  input: '../../specs/blog.yaml',
  mode: 'contract',
  output: '../../__generated__/zod-template',
  schema: 'zod',
  template: {},
  readonly: true,
  client: { baseUrl: { env: 'API_URL', source: 'process.env' }, 'tanstack-query': true },
})

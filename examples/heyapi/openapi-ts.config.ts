import { defineConfig } from '@hey-api/openapi-ts'

export default defineConfig({
  input: '../todo-contract/openapi.yaml',
  output: 'src',
  plugins: [{ name: 'orpc', compatibilityVersion: '2', validator: 'zod' }],
})

import { defineConfig } from 'drizzle-kit'

// drizzle-kit only writes the migration SQL (`pnpm generate`); the server applies it when
// it starts.
// oxlint-disable-next-line import/no-default-export -- drizzle-kit reads the default export
export default defineConfig({
  out: './migrations',
  schema: './src/db/schema.ts',
  dialect: 'sqlite',
})

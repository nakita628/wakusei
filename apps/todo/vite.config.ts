import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite-plus'
import { wakuseiVite } from 'wakusei/vite-plugin'

const api = `http://localhost:${process.env.PORT ?? 3000}`

// oxlint-disable-next-line import/no-default-export -- Vite resolves the config through its default export
export default defineConfig({
  // `wakuseiVite` regenerates the contract, the client and the handler stubs when `main.tsp`
  // or `wakusei.config.ts` changes.
  plugins: [react(), tailwindcss(), wakuseiVite()],
  resolve: { tsconfigPaths: true },
  // The page and the API share an origin: the client calls `/api` of the page, and Vite hands
  // it to whichever server is up (`dev:hono` or `dev:pure`).
  server: { proxy: { '/api': api } },
  preview: { proxy: { '/api': api } },
})

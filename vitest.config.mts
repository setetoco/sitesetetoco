import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: [
      'tests/int/**/*.int.spec.{ts,tsx}',
      'scripts/contrast/**/*.test.ts',
      // só a lógica do detector; a varredura (pnpm check:launch) fica fora
      'scripts/launch/**/*.test.ts',
    ],
    // One file at a time: parallel files race on Payload's dev schema push against the same database.
    fileParallelism: false,
  },
})

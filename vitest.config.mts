import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@': at('./src'),
      // A marker the bundler understands and Node doesn't.
      'server-only': at('./node_modules/next/dist/compiled/server-only/empty.js'),
      // Its ESM build imports names from a CommonJS package, which only bundlers allow.
      '@pump-fun/pump-sdk': at('./node_modules/@pump-fun/pump-sdk/dist/index.js'),
    },
  },
  // Some tests wait out real timeouts, and a busy machine makes that slower.
  test: { include: ['src/**/*.test.ts'], testTimeout: 20_000 },
})

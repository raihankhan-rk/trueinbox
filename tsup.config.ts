import { defineConfig } from 'tsup'

/**
 * Single build so index / doh / node share one data chunk (avoids double-embedding
 * the disposable lists in the node entry).
 */
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    doh: 'src/doh.ts',
    node: 'src/node.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: false,
  clean: true,
  treeshake: true,
  splitting: true,
  target: 'es2022',
  platform: 'neutral',
  outDir: 'dist',
  external: ['node:dns/promises', 'node:dns'],
})

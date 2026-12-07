import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      doh: 'src/doh.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: false,
    clean: true,
    treeshake: true,
    // Share bundled data JSON across index + doh entrypoints (smaller npm pack).
    splitting: true,
    target: 'es2022',
    platform: 'neutral',
    outDir: 'dist',
  },
  {
    entry: {
      node: 'src/node.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: false,
    clean: false,
    treeshake: true,
    splitting: true,
    target: 'es2022',
    platform: 'node',
    outDir: 'dist',
    external: ['node:dns/promises', 'node:dns'],
  },
])

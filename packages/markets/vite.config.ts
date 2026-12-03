import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

// Identical in every SDK package (packages/{core,markets,hauling,armature,sdk}).
export default defineConfig({
  plugins: [dts({ tsconfigPath: './tsconfig.build.json', entryRoot: 'src' })],
  build: {
    lib: {
      entry: 'src/index.ts',
      formats: ['es'],
      fileName: 'index',
    },
    outDir: 'dist',
    rollupOptions: {
      // Peer deps stay external — never bundled. Sibling packages are
      // dependencies, imported at runtime rather than copied in, so an install
      // holds one copy of each: one TriexError class for `instanceof`, one
      // gateway table, one client-identity setting.
      external: ['@mysten/sui', /^@mysten\/sui\//, 'zod', /^@trinaryex\//],
    },
  },
})

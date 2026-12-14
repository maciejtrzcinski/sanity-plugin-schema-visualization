import {defineConfig} from '@sanity/pkg-utils'

export default defineConfig({
  dist: 'dist',
  tsconfig: 'tsconfig.dist.json',
  // The computed field names content-hashed chunks, so each build would rewrite package.json.
  sideEffects: false,
})

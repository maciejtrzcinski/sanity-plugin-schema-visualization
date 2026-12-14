import sanityPluginKitOxlint from '@sanity/plugin-kit/oxlint'
import {defineConfig} from 'oxlint'

export default defineConfig({
  extends: [sanityPluginKitOxlint],
  ignorePatterns: [...(sanityPluginKitOxlint.ignorePatterns ?? [])],
  rules: {
    // Off by default upstream. Also reports an import that needs a newer 6.x
    // than the floor of the `sanity` peer range.
    'plugin-kit/studio-v7-exports': 'error',
  },
})

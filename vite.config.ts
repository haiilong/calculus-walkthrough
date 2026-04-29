import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  // Relative paths so the built bundle works no matter what subpath the
  // repo gets served from (e.g. user.github.io/calculus-walkthrough/).
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
  },
})

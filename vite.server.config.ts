import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: true,
    emitAssets: true,
    outDir: 'dist-ssr',
    target: 'node22',
    minify: false,
    rolldownOptions: {
      input: {
        index: 'server/index.ts',
        'html-export': 'server/htmlExportWorker.ts',
        'zip-visualizations': 'server/zipVisualizationsWorker.ts',
      },
      output: { entryFileNames: '[name].mjs', chunkFileNames: 'assets/[name]-[hash].mjs' },
    },
  },
})

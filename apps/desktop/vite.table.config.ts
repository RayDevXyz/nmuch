import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The character builder for the table site (apps/table/builder.js and builder.css), which the
// table server serves as it serves the rest of apps/table. Run `pnpm build:table` after changing
// the wizard (src/dnd/CharacterWizard.tsx, creation.ts, builder.css) and commit the result.
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: '../table',
    emptyOutDir: false,
    target: 'safari13',
    minify: 'esbuild',
    lib: { entry: 'src/dnd/tableBuilder.tsx', formats: ['iife'], name: 'bwBuilderBundle', fileName: () => 'builder.js', cssFileName: 'builder' },
    rollupOptions: { output: { assetFileNames: 'builder[extname]' } },
  },
})

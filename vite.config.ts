import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte()],
  optimizeDeps: {
    // Preserve the SDK's relative worker URL, but prebundle its CommonJS imports.
    exclude: ['@paddleocr/paddleocr-js'],
    include: ['clipper-lib', '@techstark/opencv-js'],
  },
  build: {
    // The offline manifest must include lazy chunks, not arbitrary public data.
    manifest: true,
    rolldownOptions: {
      output: {
        // Use the same binary for the SDK's bundled ORT import and the
        // explicit worker path instead of emitting a second 24 MiB copy.
        assetFileNames: ({ names }) => names.includes('ort-wasm-simd-threaded.jsep.wasm')
          ? 'ocr/[name][extname]'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
})

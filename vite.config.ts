import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: '/',
  publicDir: resolve(__dirname, 'src/renderer/public'),
  plugins: [react()],
  build: {
    outDir: resolve(__dirname, 'out/renderer'),
    emptyOutDir: true,
    target: 'chrome140',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'src/renderer/main/index.html'),
        overlay: resolve(__dirname, 'src/renderer/overlay/index.html'),
        capture: resolve(__dirname, 'src/renderer/capture/index.html'),
      },
    },
  },
});

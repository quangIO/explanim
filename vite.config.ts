import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { remoteControlPlugin } from './src/relay/vite.js';

export default defineConfig(({ command }) => ({
  root: 'example',
  base: './',
  plugins: [remoteControlPlugin()],
  resolve: {
    // Live source in development. The production example tests the package exports.
    tsconfigPaths: command === 'serve',
    alias: [
      // Use one set of glyphs for MathJax's default and selected font.
      {
        find: '#default-font',
        replacement: fileURLToPath(
          new URL('.', import.meta.resolve('@mathjax/mathjax-tex-font/js/svg.js')),
        ),
      },
    ],
  },
  build: { outDir: '../demo-dist', emptyOutDir: true },
}));

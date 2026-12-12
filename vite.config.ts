import { defineConfig, configDefaults } from 'vitest/config';
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';

// base must match the GitHub Pages project subpath:
// https://systemslibrarian.github.io/crypto-lab-pseudorandom-code/
export default defineConfig({
  base: '/crypto-lab-pseudorandom-code/',
  plugins: [
    pyodideAssets(),
    pythonKit({
      fileName: 'pseudorandom-code-python-kit.zip',
      prefix: 'pseudorandom-code-python-kit',
    }),
  ],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: { input: { index: 'index.html' } },
  },
  test: {
    // Colocated unit tests only; keep Playwright specs in e2e/ out of the Vitest run.
    include: ['src/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**'],
    // The rate suites (acceptance over 300+ trials, 300 keys of weak-key
    // sampling) are real computation, not fixtures, and they are the slowest
    // honest thing in this repo. Measured at ~90s for the whole run.
    testTimeout: 600_000,
  },
});

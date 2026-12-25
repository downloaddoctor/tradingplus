import { defineConfig } from 'vitest/config'

// workers inherit NODE_OPTIONS: hides the ExperimentalWarning noise
process.env.NODE_OPTIONS = ((process.env.NODE_OPTIONS ?? '') + ' --no-warnings').trim()

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',

    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      reporter: ['text-summary', 'html'],
      thresholds: { statements: 26, branches: 24, functions: 14, lines: 27 }
    }
  }
})

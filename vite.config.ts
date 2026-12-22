import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // どの階層に置いても動くように、相対パスで読み込む
  base: './',
  plugins: [react()],
  build: { target: 'es2023' },
  test: { include: ['src/**/*.test.ts'] },
})

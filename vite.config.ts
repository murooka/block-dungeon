import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** フォントのうち、いまのブラウザが使わない woff 形式を配布物に含めない */
const woff2Only: Plugin = {
  name: 'woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('@fontsource') || !id.endsWith('.css')) return null
    return code.replaceAll(/, url\([^)]*\.woff\) format\('woff'\)/g, '')
  },
}

export default defineConfig({
  // どの階層に置いても動くように、相対パスで読み込む
  base: './',
  plugins: [woff2Only, react()],
  build: {
    target: 'es2023',
    // 配布物に含まれるライブラリとフォントの、ライセンスの一覧
    license: { fileName: 'licenses.txt' },
  },
  test: { include: ['src/**/*.test.ts'] },
})

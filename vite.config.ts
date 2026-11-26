import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { i18nHtml } from './vite/i18nHtml.ts'
import { patchPsychoscript } from './vite/patchPsychoscript.ts'

export default defineConfig({
  plugins: [patchPsychoscript(), i18nHtml(), react(), cloudflare()],
  // Web Worker（沙箱）是单独的子构建，补丁要再注册一次，否则 Worker 包里仍是未打补丁的运行时。
  worker: { format: 'es', plugins: () => [patchPsychoscript()] },
  // 不预构建 psychoscript，让 dev 也走 load 钩子。
  optimizeDeps: { exclude: ['psychoscript'] },
})

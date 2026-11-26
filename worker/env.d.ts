// Worker 由 @cloudflare/vite-plugin 经 Vite 构建：import.meta.env.DEV 在 dev 为 true、生产构建里被替换成 false。
interface ImportMeta {
  readonly env: { readonly DEV: boolean }
}

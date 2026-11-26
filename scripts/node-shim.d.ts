// 未安装 @types/node，这里只声明脚本与测试用到的少数 Node API。
declare module 'node:fs' {
  export type Dirent = { name: string; isDirectory(): boolean }
  export function readFileSync(path: URL | string, encoding: 'utf8'): string
  export function writeFileSync(path: URL | string, data: string): void
  export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[]
  export function mkdtempSync(prefix: string): string
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void
  export function existsSync(path: string): boolean
  export function statSync(path: string): { isFile(): boolean }
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
}
declare module 'node:http' {
  type Req = { method?: string; url?: string; headers: Record<string, string | string[] | undefined>; on(ev: 'data', cb: (c: Uint8Array) => void): void; on(ev: 'end', cb: () => void): void }
  type Res = { statusCode: number; setHeader(k: string, v: string): void; writeHead(status: number, headers: Record<string, string>): void; end(body?: string | Uint8Array): void }
  type Server = { listen(port: number, host: string, cb?: () => void): void; close(): void }
  export function createServer(handler: (req: Req, res: Res) => void): Server
}
declare module 'node:os' {
  export function tmpdir(): string
}
declare const process: { argv: string[]; env: Record<string, string | undefined>; exit(code: number): never }

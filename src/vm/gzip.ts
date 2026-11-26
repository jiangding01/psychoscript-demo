// 基于 CompressionStream 的 gzip/gunzip，浏览器、Worker、Node 24 都可用。
const collect = async (stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> => {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error('too-large')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

const through = (bytes: Uint8Array, t: CompressionStream | DecompressionStream, maxBytes: number) =>
  collect(new Blob([bytes as unknown as ArrayBuffer]).stream().pipeThrough(t as unknown as TransformStream<Uint8Array, Uint8Array>), maxBytes)

export const gzip = (bytes: Uint8Array): Promise<Uint8Array> =>
  through(bytes, new CompressionStream('gzip'), Number.MAX_SAFE_INTEGER)

/** 解压；超过 maxBytes 抛 Error('too-large')，用于防压缩炸弹。 */
export const gunzip = (bytes: Uint8Array, maxBytes: number = Number.MAX_SAFE_INTEGER): Promise<Uint8Array> =>
  through(bytes, new DecompressionStream('gzip'), maxBytes)

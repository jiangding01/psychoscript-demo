// 一次「改快照 → 恢复」的完整流程：伪造、（可选）验签、（可选）幂等，结果归一成 Outcome。
import {
  fragment,
  getOrders,
  inspectSnapshot,
  joinSigned,
  makeHmacKey,
  patchVar,
  resetLedger,
  resumeApproved,
  runUntilApprove,
  signSnapshot,
  signatureOf,
  splitSigned,
} from '../../vm/surgery.ts'
import type { Outcome, SnapInfo } from './surgeryMachine.ts'

/** 开局时一次性准备好的材料：原始快照、宿主持有的 HMAC 密钥、服务器签发的原始签名。 */
export type SurgeryKit = { original: Uint8Array; key: CryptoKey; sig: Uint8Array }

export type AttemptConfig = { hmac: boolean; idem: boolean; total: number }

/**
 * 篡改者手里只有快照和原始签名：改了字节，但没有密钥，没法重新签名，
 * 所以开 HMAC 时送去验证的是「原始签名 + 改过的字节」。
 */
export const attemptResume = async (kit: SurgeryKit, cfg: AttemptConfig, originalTotal: number | null): Promise<Outcome> => {
  const body = cfg.total === originalTotal ? kit.original : patchVar(kit.original, 'total', cfg.total)
  const payload = cfg.hmac ? joinSigned(kit.sig, body) : body
  const before = getOrders().length
  try {
    const r = await resumeApproved(payload, { hmacKey: cfg.hmac ? kit.key : undefined, idempotency: cfg.idem })
    if (!r.result.ok) {
      if (r.result.error.kind === 'BadSignature') {
        return { kind: 'bad-signature', expected: fragment(await signatureOf(body, kit.key)), got: fragment(kit.sig) }
      }
      return { kind: 'error', message: r.result.error.message }
    }
    const id = (r.result.value as { placed?: { id?: number } } | null)?.placed?.id
    const order = r.orders.find((o) => o.id === id)
    if (!order) return { kind: 'error', message: 'order not found in ledger' }
    return { kind: 'paid', orderId: order.id, paid: order.total, key: order.key, deduped: r.orders.length === before }
  } catch (e) {
    return { kind: 'error', message: e instanceof Error ? e.message : String(e) }
  }
}

/** 开局：清空账本，真跑到 approve 挂起，取快照、解剖、签名。 */
export const prepareKit = async (): Promise<{ kit: SurgeryKit; snap: SnapInfo }> => {
  resetLedger()
  const original = await runUntilApprove()
  const { source: _source, ...info } = await inspectSnapshot(original)
  const key = await makeHmacKey()
  const { sig } = splitSigned(await signSnapshot(original, key))
  return { kit: { original, key, sig }, snap: { ...info, sig: fragment(sig) } }
}

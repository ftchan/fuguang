import { payloadHash } from './payloadHash';
import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex } from "@noble/hashes/utils.js"
import { SyncHttpError, type SyncProvider } from "./SyncProvider"
import { hashBytes } from "./S3Provider"

export const partMime = "application/x-yumo-part"
export const chunkSize = 1024 * 1024
export type Attachment = { hash: string; parts: string[]; size: number }

export function validateFile(file: Attachment) {
  const digest = /^[a-f0-9]{64}$/
  if (
    !file ||
    typeof file.hash !== "string" ||
    !digest.test(file.hash) ||
    !Number.isSafeInteger(file.size) ||
    file.size < 0 ||
    file.size > 128 * chunkSize ||
    !Array.isArray(file.parts) ||
    file.parts.length !== Math.ceil(file.size / chunkSize) ||
    file.parts.some((h) => typeof h !== "string" || !digest.test(h))
  )
    throw new Error("附件索引无效")
}
export function partSize(file: Attachment, index: number) {
  return 6 + Math.min(chunkSize, file.size - index * chunkSize)
}

// Only retry immutable objects. A lost PUT response can be checked by hash on conflict.
export async function retryTransfer<T>(job: () => Promise<T>, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new Error("同步已取消")
    try {
      return await job()
    } catch (error) {
      if (
        attempt >= 2 ||
        signal?.aborted ||
        (error instanceof SyncHttpError && ![408, 429, 500, 502, 503, 504].includes(error.status))
      )
        throw error
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt))
    }
  }
}
export async function downloadAsset(provider: SyncProvider, hash: string, signal?: AbortSignal) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("附件路径无效")
  return retryTransfer(async () => {
    const { bytes } = await provider.read("assets/" + hash)
    if (await payloadHash(bytes) !== hash) throw new Error("远端附件哈希校验失败")
    return bytes
  }, signal)
}

// Verify the complete stream in addition to the immutable per-object hashes.
// A reordered or truncated manifest must fail even if every object is genuine.
export function fileVerifier(file: Attachment) {
  validateFile(file)
  const digest = sha256.create()
  let index = 0
  return {
    append(bytes: Uint8Array) {
      if (
        bytes.length !== partSize(file, index) ||
        hashBytes(bytes) !== file.parts[index] ||
        new TextDecoder().decode(bytes.subarray(0, 6)) !== "YUMO1\0"
      )
        throw new Error("附件分块校验失败")
      index++
      const raw = bytes.subarray(6)
      digest.update(raw)
      return raw
    },
    finish() {
      if (index !== file.parts.length || bytesToHex(digest.digest()) !== file.hash)
        throw new Error("完整文件校验失败")
    },
  }
}

export function verifyBackedUpFiles(
  envelopes: Iterable<string>,
  entries: Record<string, Uint8Array>,
  indexed: Set<string>,
) {
  const verified = new Set<string>()
  for (const envelope of envelopes) {
    if (!envelope.includes('"file"')) continue
    const root = JSON.parse(envelope)
    const stack = [root.payload ?? root]
    while (stack.length) {
      const node = stack.pop()
      if (Array.isArray(node?.content)) for (const child of node.content) stack.push(child)
      if (node?.type !== "yuCard" || !node.attrs?.file) continue
      const file = node.attrs.file as Attachment
      const key = JSON.stringify(file)
      if (verified.has(key)) continue
      const verifier = fileVerifier(file)
      for (const hash of file.parts) {
        const bytes = entries["assets/" + hash]
        if (!indexed.has(hash) || !bytes) throw new Error("备份缺少附件分块")
        verifier.append(bytes)
      }
      verifier.finish()
      verified.add(key)
    }
  }
}

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export const hashBytes = (bytes: Uint8Array) => bytesToHex(sha256(bytes));

type Digest = (bytes: Uint8Array) => Promise<ArrayBuffer>;
let nativeDigest: Digest | undefined;

// The mobile entry point installs Expo Crypto. Desktop and small protocol
// records retain the synchronous implementation, including the SigV4 vectors.
export function configurePayloadDigest(digest: Digest | undefined) {
  nativeDigest = digest;
}

export async function payloadHash(bytes: Uint8Array): Promise<string> {
  if (!nativeDigest || bytes.byteLength < 8192) return hashBytes(bytes);
  // Expo may resolve synchronously on Android. Give the JS event loop a turn
  // between file reads, verification, signing and readback, even on cache hits.
  const digest = nativeDigest;
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  const result = new Uint8Array(await digest(bytes));
  if (result.byteLength !== 32) throw new Error('文件校验失败，请重试');
  return bytesToHex(result);
}

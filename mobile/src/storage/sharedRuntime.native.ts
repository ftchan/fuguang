import { CryptoDigestAlgorithm, digest, randomUUID } from 'expo-crypto';
import { configureUUID } from '@yumo/core/ports.ts';
import { configurePayloadDigest } from '@yumo/sync-core/payloadHash.ts';

configureUUID(randomUUID);
configurePayloadDigest(bytes => {
  const buffer = bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer : bytes.slice().buffer;
  return digest(CryptoDigestAlgorithm.SHA256, buffer);
});

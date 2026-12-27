import type { InternalAddress } from '@yumo/core/domain/knowledge.ts';
export let pendingAddress: InternalAddress | undefined;
export function openInternal(address: InternalAddress) {
  window.dispatchEvent(new CustomEvent('yumo-open-document', { detail: address }));
}
export function setPendingAddress(address: InternalAddress) { pendingAddress = address; }
export function clearPendingAddress() { pendingAddress = undefined; }

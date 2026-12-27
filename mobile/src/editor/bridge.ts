import { BridgeExtension } from '@10play/tentap-editor';

import type { EditorRequest as CoreRequest, EditorReply } from '@yumo/editor-core/types.ts';
export type { EditorReply };
export type EditorCommand = CoreRequest['action'] | 'insertReference';
export type EditorRequest = Omit<CoreRequest, 'action'> & { action: EditorCommand };
export interface ShiyeEditorInstance {
  shiye(request: EditorRequest): Promise<EditorReply>;
}

export const ShiyeBridge = new BridgeExtension<{}, ShiyeEditorInstance>({
  forceName: 'shiye',
  extendEditorInstance: (_send, _ref, _state, _set, _platform, context) => ({
    shiye: (request) => {
      if (!context) return Promise.reject(new Error('编辑器桥接尚未就绪'));
      return context.rpc<EditorReply>({ type: 'shiye-request', payload: request }, { timeoutMs: 5000 });
    },
  }),
});

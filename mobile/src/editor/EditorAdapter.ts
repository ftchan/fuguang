import type { EditorBridge } from '@10play/tentap-editor';
import { randomUUID } from 'expo-crypto';
import type { ContentNode } from '../domain/document';
import type { EditorCommand, EditorReply, ShiyeEditorInstance } from './bridge';

/** App-facing boundary: TenTap and WebView details stay out of repositories. */
export class EditorAdapter {
  sessionId = randomUUID();
  private requestRevision = 0;
  private active = true;
  private presentationRevision = 0;
  acceptsTitle(event: { documentId?: string; sessionId?: string; revision?: number }) {
    return this.active && event?.documentId === this.documentId && event.sessionId === this.sessionId
      && event.revision === this.presentationRevision;
  }
  constructor(readonly documentId: string, private readonly editor: EditorBridge & ShiyeEditorInstance) {}
  activate() { this.active = true; this.sessionId = randomUUID(); }
  async execute(action: EditorCommand, options: { blockId?: string; value?: string; assetId?: string; from?: number; to?: number } = {}): Promise<EditorReply> {
    const revision = ++this.requestRevision;
    if (action === 'presentation') this.presentationRevision = revision;
    const result = await this.editor.shiye({ documentId: this.documentId, sessionId: this.sessionId, revision, action, ...options });
    if (!this.active || result.sessionId !== this.sessionId || result.documentId !== this.documentId || result.revision !== revision) throw new Error('已忽略过期的编辑器响应');
    if (result.error) throw new Error(result.error);
    return result;
  }
  async snapshot(): Promise<{ payload: ContentNode; text: string }> {
    const result = await this.execute('snapshot');
    if (!result.payload) throw new Error('未能读取正文快照');
    return { payload: result.payload, text: result.text ?? '' };
  }
  selection() { return this.editor.getEditorState().selection; }
  dispose() { this.active = false; }
}

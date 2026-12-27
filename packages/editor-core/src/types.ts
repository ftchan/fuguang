import type { BlockAction } from './blockCommands';
import type { TableInfo } from './tableEditing';
import type { ContentNode } from '@yumo/core/domain/document.ts';
export interface FormatState {
  from: number; to: number; level: number; alignment: string
  fontSize: string; color: string; highlight: string
}
export type EditorCommand = 'formatInfo' | 'paragraphStyle' | 'textAlign' | 'fontSize' | 'color' | 'highlight' | BlockAction | 'knowledgeReply' | 'jumpBlock' | 'snapshot' | 'viewState' | 'assets' | 'presentation' | 'table' | 'addRow' | 'deleteRow' | 'addColumn' | 'deleteColumn'
  | 'tableInfo' | 'selectRows' | 'selectColumns' | 'mergeCells' | 'splitCell' | 'clearCells' | 'addRowBefore' | 'addColumnBefore' | 'header' | 'deleteTable' | 'afterTable' | 'codeBlock' | 'divider' | 'image' | 'replaceImage' | 'deleteImage' | 'link' | 'heading'
  | 'bold' | 'italic' | 'strike' | 'bulletList' | 'orderedList' | 'taskList' | 'blockquote' | 'undo' | 'redo';
export interface EditorRequest {
  documentId: string; sessionId: string; revision: number; action: EditorCommand;
  blockId?: string; value?: string; assetId?: string; from?: number; to?: number;
}
export interface EditorReply {
  documentId: string; sessionId: string; revision: number;
  format?: FormatState; payload?: ContentNode; text?: string; error?: string; table?: TableInfo | null;
}

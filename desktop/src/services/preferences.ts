import { preferenceQueue } from '@yumo/core/storage/preferenceQueue.ts'
import { create } from 'zustand'
import { repo } from './data'
export const defaultEditorPreferences={doubleClickCloseTab:true,showWordCount:true,spellcheck:false,markdownShortcuts:true,startPage:'index' as 'index'|'memos'|'last',defaultLibrary:'inbox'}
export type EditorPreferences=typeof defaultEditorPreferences
export const useEditorPreferences=create<{value:EditorPreferences}>(()=>({value:defaultEditorPreferences}))
const writes = preferenceQueue(
  () => useEditorPreferences.getState().value,
  value => useEditorPreferences.setState({ value }),
)
export const flushEditorPreferences = writes.flush
export async function loadEditorPreferences(){
  const saved=await repo.preference<Partial<EditorPreferences>>('editorPreferences',{})
  useEditorPreferences.setState({value:{...defaultEditorPreferences,...saved}})
}
export function updateEditorPreferences(patch:Partial<EditorPreferences>){
  return writes.update(patch, value => repo.setPreference('editorPreferences', value))
}

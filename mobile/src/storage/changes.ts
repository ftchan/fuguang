import { create } from 'zustand';
export const useDataChanges = create<{ version: number }>(() => ({ version: 0 }));
export function notifyDataChanged() { useDataChanges.setState(state => ({ version: state.version + 1 })); }

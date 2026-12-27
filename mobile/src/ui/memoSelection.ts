import { create } from 'zustand';

// Transient mode shared with the tab bar; selected document IDs stay in the screen.
export const useMemoSelectionMode = create<{ selecting: boolean; setSelecting(value: boolean): void }>(set => ({
  selecting: false,
  setSelecting: selecting => set({ selecting }),
}));

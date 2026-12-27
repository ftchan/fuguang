export const saveMessages = { saved: '已保存在本机', pending: '正在自动保存…', failed: '保存失败' } as const

/** Presentation only: the draft queue and navigation flush are not delayed. */
export function createSaveStatus(show: (text: string) => void, quietMs = 1200) {
  let revision = 0, active = true, text: string = saveMessages.saved;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const emit = (next: string) => {
    if (active && text !== next) { text = next; show(next); }
  };
  return {
    activate() { active = true; },
    changed() {
      clearTimeout(timer);
      revision++;
      emit(saveMessages.pending);
    },
    version() { return revision; },
    saved(version: number) {
      if (!active || version !== revision) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (version === revision) emit(saveMessages.saved);
      }, quietMs);
    },
    failed() { clearTimeout(timer); emit(saveMessages.failed); },
    dispose() { active = false; clearTimeout(timer); },
  };
}

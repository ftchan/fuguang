export const exitWindowMs = 2000;

// One instance per focused tab. Ignore late draft completions after losing focus.
export function createTabExit(actions: {
  prompt(visible: boolean): void;
  save(): Promise<void>;
  exit(): void;
  failed(error: unknown): void;
}) {
  let deadline: number | undefined;
  let attempt = 0;
  let saving = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function reset() {
    attempt++;
    saving = false;
    clearTimeout(timer);
    if (deadline !== undefined) actions.prompt(false);
    deadline = undefined;
  }

  function back() {
    if (saving) return true;
    const now = performance.now();
    if (deadline === undefined || now >= deadline) {
      clearTimeout(timer);
      deadline = now + exitWindowMs;
      actions.prompt(true);
      timer = setTimeout(reset, exitWindowMs);
      return true;
    }
    reset();
    saving = true;
    const current = attempt;
    void actions.save().then(() => {
      if (current === attempt) actions.exit();
    }, error => {
      if (current !== attempt) return;
      saving = false;
      actions.failed(error);
    });
    return true;
  }

  return { back, reset };
}

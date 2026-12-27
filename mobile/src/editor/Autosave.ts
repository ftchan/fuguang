export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

/** One writer, coalesced changes, no concurrent snapshots, bounded debounce. */
export class Autosave {
  private timer?: ReturnType<typeof setTimeout>;
  private firstChange?: number;
  private generation = 0;
  private savedGeneration = 0;
  private running?: Promise<void>;
  private disposed = false;
  private failed = false;

  constructor(
    private readonly save: () => Promise<void>,
    private readonly status: (value: SaveStatus) => void,
    private readonly delay = 500,
    private readonly maxDelay = 2000,
  ) {}

  changed() {
    if (this.disposed) return;
    this.generation++;
    this.status(this.failed ? 'error' : 'dirty');
    this.firstChange ??= Date.now();
    clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(this.delay, this.maxDelay - (Date.now() - this.firstChange)));
    this.timer = setTimeout(() => { void this.flush().catch(() => {}); }, wait);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.running) {
      await this.running;
      if (this.savedGeneration < this.generation) return this.flush();
      return;
    }
    if (this.savedGeneration === this.generation) return;
    const generation = this.generation;
    this.firstChange = undefined;
    this.status('saving');
    this.running = this.save();
    try {
      await this.running;
      this.failed = false;
      this.savedGeneration = generation;
      this.status(this.generation === generation ? 'saved' : 'dirty');
    } catch (error) {
      this.failed = true;
      this.status('error');
      throw error;
    } finally {
      this.running = undefined;
    }
    if (this.generation > generation) return this.flush();
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
  }
}

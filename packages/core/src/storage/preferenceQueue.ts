// A preference object is stored as one JSON row. Show edits immediately, but
// build each write from the last successful version, even across page changes.
export function preferenceQueue<T extends object>(read: () => T, display: (value: T) => void) {
  let saved: T
  const pending: Partial<T>[] = []
  let tail = Promise.resolve()

  function update(patch: Partial<T>, persist: (value: T) => Promise<void>) {
    if (!pending.length) saved = read()
    pending.push(patch)
    const job = tail.catch(() => {}).then(async () => {
      const next = { ...saved, ...patch }
      try {
        await persist(next)
        saved = next
      } catch (error) {
        // Later edits still win, including a second click on the same switch.
        display(Object.assign({}, saved, ...pending.slice(1)))
        throw error
      } finally {
        pending.shift()
      }
    })
    tail = job
    display({ ...read(), ...patch })
    return job
  }

  async function flush() {
    while (pending.length) await tail
  }

  return { update, flush }
}

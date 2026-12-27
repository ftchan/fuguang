import { useEffect, useRef, useState } from "react";

// Debounce bursts, but refresh at least once per second during sustained input.
export function useMemoSearch(value: string, composing: boolean) {
  const [query, setQuery] = useState(value);
  const started = useRef<number | null>(null);
  useEffect(() => {
    if (composing) {
      started.current = null;
      return;
    }
    if (!value || value === query) {
      started.current = null;
      setQuery(value);
      return;
    }
    const now = Date.now();
    started.current ??= now;
    const timer = setTimeout(() => {
      started.current = null;
      setQuery(value);
    }, Math.min(300, Math.max(0, 1000 - (now - started.current))));
    return () => clearTimeout(timer);
  }, [value, composing, query]);
  return query;
}

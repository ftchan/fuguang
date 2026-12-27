import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useDataChanges } from './changes';
import { DocumentRepository } from './DocumentRepository';

export function useRepository() {
  const db = useSQLiteContext();
  return useMemo(() => new DocumentRepository(db), [db]);
}
// Swipe destinations need an initial local snapshot before their first focus.
// Subsequent visits use the same focus refresh as every other screen.
function useQueryEffect(load: () => () => void, preview: boolean) {
  const focused = useIsFocused();
  const visited = useRef(false);
  // Cached tab pages are already visible during a drag. Postpone only the
  // return-to-tab refresh, never a new query, explicit refresh or data change.
  const previous = useRef<typeof load | null>(null);
  useFocusEffect(useCallback(() => {
    const returning = preview && visited.current && previous.current === load;
    previous.current = load;
    if (!returning) return load();
    let dispose: (() => void) | undefined;
    const timer = setTimeout(() => { dispose = load(); }, 320);
    return () => { clearTimeout(timer); dispose?.(); };
  }, [preview, load]));
  useEffect(() => {
    if (focused) visited.current = true;
    else if (preview && !visited.current) return load();
  }, [focused, preview, load]);
}

export function useQuery<T>(query: () => Promise<T>, dependencies: unknown[] = [], preview = false) {
  const dataVersion = useDataChanges(s => s.version);
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(v => v + 1), []);
  useQueryEffect(useCallback(() => {
    let active = true;
    setError(undefined);
    query().then(value => { if (active) setData(value); }).catch(e => { if (active) setError(String(e)); });
    return () => { active = false; };
  // Callers explicitly specify reactive query dependencies.
  }, [...dependencies, version, dataVersion]), preview);
  return { data, error, refresh };
}

// Keep loaded pages on a same-query focus refresh so returning from a document
// does not shrink the list underneath the native scroll position.
export function usePagedQuery<T, C>(query: (cursor?: C) => Promise<{ items: T[]; nextCursor?: C }>, dependencies: unknown[], preview = false) {
  const dataVersion = useDataChanges(s => s.version);
  const key = useMemo(() => ({}), dependencies);
  const previous = useMemo<{ items?: T[]; cursor?: C }>(() => ({}), [key]);
  const [state, setState] = useState<{ key: object; items?: T[]; cursor?: C; loading: boolean; error?: string }>({ key, loading: true });
  const [version, setVersion] = useState(0);
  const actions = useMemo<{ load?: () => void }>(() => ({}), []);
  const refresh = useCallback(() => setVersion(value => value + 1), []);
  useQueryEffect(useCallback(() => {
    let active = true, busy = true;
    actions.load = undefined;
    const target = previous.items?.length ?? 0;
    setState({ key, items: previous.items, cursor: previous.cursor, loading: true });
    const load = async () => {
      if (!active || busy || previous.cursor === undefined) return;
      busy = true; setState({ key, items: previous.items, cursor: previous.cursor, loading: true });
      try {
        const result = await query(previous.cursor);
        if (!active) return;
        previous.items = [...(previous.items ?? []), ...result.items]; previous.cursor = result.nextCursor;
        setState({ key, items: previous.items, cursor: previous.cursor, loading: false });
      } catch (error) { if (active) setState({ key, items: previous.items, cursor: previous.cursor, loading: false, error: String(error) }); }
      finally { busy = false; }
    };
    void (async () => {
      try {
        let cursor: C | undefined, items: T[] = [];
        do {
          const result = await query(cursor);
          if (!active) return;
          items.push(...result.items); cursor = result.nextCursor;
        } while (cursor !== undefined && items.length < target);
        if (!active) return;
        previous.items = items; previous.cursor = cursor;
        actions.load = () => { void load(); };
        setState({ key, items, cursor, loading: false });
      } catch (error) { if (active) setState({ key, items: previous.items, cursor: previous.cursor, loading: false, error: String(error) }); }
      finally { busy = false; }
    })();
    return () => { active = false; actions.load = undefined; };
  }, [key, version, dataVersion]), preview);
  return { data: state.key === key ? state.items : undefined, error: state.key === key ? state.error : undefined, loading: state.key !== key || state.loading, hasMore: state.key === key && state.cursor !== undefined, refresh, loadMore: useCallback(() => actions.load?.(), [actions]) };
}

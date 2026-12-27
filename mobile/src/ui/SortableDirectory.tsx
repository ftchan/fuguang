import { useReducedMotion } from './motion';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type ElementRef } from 'react';
import { Animated, FlatList, LayoutAnimation, View, Vibration } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { flattenDirectory, projectDirectoryDrag, restoreDirectoryDrag, type DirectoryDragTarget, type DirectoryProjectedRow } from '../domain/directory';
import { useTheme } from './theme';
import { message } from './components';
import { FigmaIcon } from './FigmaIcon';
import { Text } from './Typography';
type NativeView = ElementRef<typeof View>;
type Row = ReturnType<typeof flattenDirectory>[number];
type Target = DirectoryDragTarget;

export function SortableDirectory({ rows, header, empty, renderRow, getLabel, onDragStart, onMove, disabled }: { rows: Row[]; header: ReactNode; empty: ReactNode; renderRow(row: Row): ReactNode; getLabel(row: Row): string; onDragStart(row: Row): void; onMove(id: string, target: string, before: boolean, inside: boolean): Promise<void>; disabled: boolean }) {
  const c = useTheme(), reduced = useReducedMotion(), list = useRef<FlatList<DirectoryProjectedRow>>(null), frame = useRef<NativeView>(null);
  const motion = useRef(reduced); motion.current = reduced;
  const layoutUntil = useRef(0);
  const animateLayout = useCallback(() => {
    if (motion.current) return;
    layoutUntil.current = Date.now() + 190;
    LayoutAnimation.configureNext({ duration: 180, update: { type: 'easeInEaseOut' }, create: { type: 'easeInEaseOut', property: 'opacity' }, delete: { type: 'easeInEaseOut', property: 'opacity' } });
  }, []);
  const placeholder = useRef<NativeView>(null);
  const measuring = useRef(false);
  const measurement = useRef<Promise<void> | undefined>(undefined);
  const endTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refs = useRef(new Map<string, NativeView>()), offset = useRef(0), bounds = useRef({ y: 0, height: 0 });
  const rowById = useMemo(() => new Map(rows.map(row => [row.item.id, row])), [rows]);
  const current = useRef({ rows, rowById, onDragStart, onMove, disabled }); current.current = { rows, rowById, onDragStart, onMove, disabled };
  const alive = useRef(true), generation = useRef(0), saving = useRef(false);
  const drag = useRef<{ row: Row; finger: number; grab: number; moved: boolean; released?: boolean; target?: Target } | null>(null);
  const y = useRef(new Animated.Value(0)).current;
  const [active, setActive] = useState<Row>(), [target, setTarget] = useState<Target>();
  const [pending, setPending] = useState(false);
  const [dropPreview, setDropPreview] = useState<{ rows: Row[]; id: string; target: Target }>();
  const clear = useCallback(() => { generation.current++; if (endTimer.current) clearTimeout(endTimer.current); drag.current = null; if (alive.current) { setActive(undefined); setTarget(undefined); setDropPreview(undefined); } }, []);
  useFocusEffect(useCallback(() => () => clear(), [clear]));
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; if (endTimer.current) clearTimeout(endTimer.current); drag.current = null; }; }, []);
  useEffect(() => { if (drag.current && !rows.some(row => row.item.id === drag.current?.row.item.id)) clear(); }, [rows, clear]);
  const measureTarget = useCallback(() => {
    const session = drag.current; if (!session || !session.moved || Date.now() < layoutUntil.current) return;
    const ticket = generation.current;
    const peers = [...refs.current.keys()].map(id => current.current.rowById.get(id)).filter((row): row is Row => !!row && row.item.id !== session.row.item.id);
    if (measuring.current) return measurement.current;
    measuring.current = true;
    const peerPositions = Promise.all(peers.map(row => new Promise<{ id: string; middle: number } | undefined>(resolve => {
      const ref = refs.current.get(row.item.id); if (!ref) { resolve(undefined); return; }
      ref.measureInWindow((_x, top, width, height) => resolve(width && height && top + height > bounds.current.y && top < bounds.current.y + bounds.current.height ? { id: row.item.id, middle: top + height / 2 } : undefined));
    })));
    const gapPosition = new Promise<{ top: number; bottom: number } | undefined>(resolve => {
      if (!placeholder.current) { resolve(undefined); return; }
      placeholder.current.measureInWindow((_x, top, width, height) => resolve(width && height ? { top, bottom: top + height } : undefined));
    });
    const promise = Promise.all([peerPositions, gapPosition]).then(([values, gap]) => {
      if (!alive.current || ticket !== generation.current || drag.current !== session) return;
      // Once the list makes room, staying inside that room must not chase the shifted rows.
      if (gap && session.finger >= gap.top && session.finger <= gap.bottom) return;
      const candidates = values.filter((value): value is { id: string; middle: number } => !!value);
      const closest = candidates.sort((a, b) => Math.abs(a.middle - session.finger) - Math.abs(b.middle - session.finger))[0];
      if (!closest) return;
      const hovered = current.current.rowById.get(closest.id)!;
      const before = session.finger < closest.middle;
      const next = { id: closest.id, before, inside: !before && !hovered.item.documentId && hovered.open };
      if (session.target?.id === next.id && session.target.before === next.before && !!session.target.inside === next.inside) return;
      session.target = next;
      animateLayout(); setTarget(next);
    }).finally(() => { measuring.current = false; measurement.current = undefined; });
    measurement.current = promise; return promise;
  }, []);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const session = drag.current; if (!session || session.released) return;
      const { y: top, height } = bounds.current;
      const delta = session.finger < top + 56 ? -14 : session.finger > top + height - 56 ? 14 : 0;
      if (delta) list.current?.scrollToOffset({ offset: Math.max(0, offset.current + delta), animated: false });
      measureTarget();
    }, 60);
    return () => clearInterval(timer);
  }, [active, measureTarget]);
  const begin = useCallback((row: Row, absoluteY: number) => {
    if (current.current.disabled || saving.current || drag.current) return;
    const ticket = ++generation.current;
    refs.current.get(row.item.id)?.measureInWindow((_x, top, width, height) => {
      if (!alive.current || ticket !== generation.current || !width || !height) return;
      drag.current = { row, finger: absoluteY, grab: absoluteY - top, moved: false };
      y.setValue(top - bounds.current.y); animateLayout(); setActive(row); current.current.onDragStart(row); Vibration.vibrate(12);
    });
  }, [y, animateLayout]);
  const update = useCallback((absoluteY: number, translationY: number) => {
    const session = drag.current; if (!session) return;
    session.finger = absoluteY; session.moved ||= Math.abs(translationY) > 8;
    y.setValue(absoluteY - session.grab - bounds.current.y);
  }, [y]);
  const finish = useCallback((success: boolean) => {
    const session = drag.current; animateLayout(); clear();
    if (!success || !session?.moved || !session.target || saving.current) return;
    saving.current = true; setPending(true);
    setDropPreview({ rows: current.current.rows, id: session.row.item.id, target: session.target });
    void current.current.onMove(session.row.item.id, session.target.id, session.target.before, !!session.target.inside).catch(error => { if (alive.current) setDropPreview(undefined); message(error); }).finally(() => { saving.current = false; if (alive.current) setPending(false); });
  }, [clear, animateLayout]);
  const onVisible = useCallback(() => { if (drag.current) measureTarget(); }, [measureTarget]);
  useEffect(() => { if (dropPreview && dropPreview.rows !== rows) setDropPreview(undefined); }, [rows, dropPreview]);
  const projected = useMemo(() => {
    if (active) return projectDirectoryDrag(rows, active.item.id, target);
    if (dropPreview?.rows === rows) {
      return restoreDirectoryDrag(rows, dropPreview.id, dropPreview.target);
    }
    return rows;
  }, [rows, active, target, dropPreview]);
  const renderItem = useCallback(({ item: row }: { item: DirectoryProjectedRow }) => row.placeholder ? <View ref={placeholder} collapsable={false} pointerEvents="none" accessibilityLabel={`放置：${getLabel(row)}`} style={{ marginLeft: Math.min(row.depth, 8) * 18, minHeight: 50, marginBottom: 2, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderStyle: 'dashed', borderRadius: 12, borderColor: c.muted, backgroundColor: c.soft, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <FigmaIcon name={row.item.documentId ? 'file' : 'folder'} size={18} color={c.muted} /><Text numberOfLines={1} style={{ flex: 1, fontSize: 14, fontWeight: '600', color: c.muted }}>{getLabel(row)}</Text>
  </View> : <View ref={view => { if (view) refs.current.set(row.item.id, view); else refs.current.delete(row.item.id); }} collapsable={false}>{renderRow(row)}</View>, [c.muted, c.soft, renderRow, getLabel]);
  const held = useRef(false);
  // Activation comes from the hold timer, never the first DOWN/micro-movement.
  const pan = useMemo(() => Gesture.Pan().enabled(!disabled && !pending).activateAfterLongPress(400).minDistance(10000).maxPointers(1).runOnJS(true)
    .onStart(event => {
      held.current = true; const ticket = ++generation.current;
      void Promise.all([...refs.current.keys()].map(id => new Promise<Row | undefined>(resolve => {
        const row = current.current.rowById.get(id); if (!row) { resolve(undefined); return; }
        const ref = refs.current.get(row.item.id); if (!ref) { resolve(undefined); return; }
        ref.measureInWindow((left, top, width, height) => resolve(event.absoluteX >= left && event.absoluteX <= left + width && event.absoluteY >= top && event.absoluteY <= top + height ? row : undefined));
      }))).then(matches => { const row = matches.find(Boolean); if (row && held.current && generation.current === ticket) begin(row, event.absoluteY); });
    })
    .onUpdate(event => update(event.absoluteY, event.translationY))
    .onFinalize((event, success) => {
      if (!held.current) return;
      held.current = false;
      if (!success) { finish(false); return; }
      update(event.absoluteY, event.translationY);
      if (drag.current) drag.current.released = true;
      const ticket = generation.current;
      endTimer.current = setTimeout(() => { void Promise.resolve(measureTarget()).then(() => { if (ticket === generation.current) finish(true); }); }, Math.max(0, layoutUntil.current - Date.now()) + 16);
    }), [disabled, pending, begin, update, finish, measureTarget]);
  return <GestureDetector gesture={pan}><View ref={frame} collapsable={false} style={{ flex: 1 }} onLayout={() => frame.current?.measureInWindow((_x, y, _width, height) => { bounds.current = { y, height }; })}>
    <FlatList ref={list} data={projected} keyExtractor={row => row.item.id} renderItem={renderItem} ListHeaderComponent={<>{header}</>} ListEmptyComponent={<>{empty}</>} contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 60 }} keyboardShouldPersistTaps="handled" scrollEnabled={!active} removeClippedSubviews={!active} scrollEventThrottle={32} onScroll={event => { offset.current = event.nativeEvent.contentOffset.y; }} onViewableItemsChanged={onVisible} />
    {active && <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 20, right: 20, backgroundColor: c.surface, borderRadius: 12, borderWidth: 1, borderColor: c.line, elevation: 8, maxHeight: 320, overflow: 'hidden', transform: [{ translateY: y }] }}>{renderRow({ ...active, open: false })}</Animated.View>}
  </View></GestureDetector>;
}
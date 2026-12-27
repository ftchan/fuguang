import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLibraryCover, libraryCover, parseLibraryCover } from '@yumo/core/domain/libraryCover.ts';
import { continueDrag, dragPosition, releaseDirection, underlineFrame, nextMemoSection, nextTabPath, tabSwipeDirection } from '../src/domain/tabSwipe.ts';

test('legacy colors and Noto covers keep color, optional graphic, and removal independent', () => {
  assert.deepEqual(parseLibraryCover('#c98f5d'), { color: '#c98f5d', emoji: undefined });
  const selected = libraryCover('#c98f5d', '1f331');
  assert.deepEqual(parseLibraryCover(selected), { color: '#c98f5d', emoji: '1f331' });
  assert.equal(libraryCover('#718994', parseLibraryCover(selected).emoji), '#718994|1f331');
  assert.equal(libraryCover(parseLibraryCover(selected).color), '#c98f5d');
  for (const invalid of ['red', '#c98f5d|unknown', '#c98f5d|', '#c98f5d|1f331|extra', null, {}]) assert.equal(isLibraryCover(invalid), false);
});
test('tab swipes ignore vertical scrolling and small movement and clamp at both ends', () => {
  assert.equal(tabSwipeDirection(-80, 5), 1);
  assert.equal(tabSwipeDirection(80, -4), -1);
  assert.equal(tabSwipeDirection(-20, 5), 0);
  assert.equal(tabSwipeDirection(-30, 80), 0);
  assert.equal(tabSwipeDirection(-38, 14), 1);
  assert.equal(tabSwipeDirection(20, 2, 600), -1);
  assert.equal(tabSwipeDirection(20, 2, -600), 0);
  assert.equal(nextTabPath('/', 1), '/memos');
  assert.equal(nextTabPath('/memos', 1), '/ai');
  assert.equal(nextTabPath('/ai', 1), '/profile');
  assert.equal(nextTabPath('/profile', -1), '/ai');
  assert.equal(nextTabPath('/', -1), undefined);
  assert.equal(nextTabPath('/profile', 1), undefined);
  assert.equal(nextTabPath('/document/1', 1), undefined);
});

test('seasonal artwork preserves fallback color and rejects unknown image identifiers', () => {
  for (const image of ['spring', 'summer', 'autumn', 'winter', 'mountains', 'sailboat', 'moonlight', 'wheat', 'irises', 'woodland', 'spring-garden', 'summer-pond', 'autumn-river', 'winter-snow'] as const) {
    const saved = libraryCover('#c98f5d', undefined, image);
    assert.equal(isLibraryCover(saved), true);
    assert.deepEqual(parseLibraryCover(saved), { color: '#c98f5d', emoji: undefined, image });
    assert.equal(libraryCover('#718994', undefined, parseLibraryCover(saved).image), `#718994|image:${image}`);
  }
  for (const invalid of ['#c98f5d|image:unknown', '#c98f5d|image:../spring', '#c98f5d|image:spring|extra']) {
    assert.equal(isLibraryCover(invalid), false);
  }
});

import { defaultCover, resolveLibraryMark } from '../src/domain/libraryMark.ts';

test('Inbox substitutes only the legacy slot, keeping custom pictures, emoji and ordinary library icons', () => {
  for(const value of ['#c98f5d','#FFFFFF|image:icon-development','']) {
    assert.deepEqual(resolveLibraryMark('inbox',value),{kind:'icon',image:'inbox'});
  }
  assert.equal(resolveLibraryMark('work','#FFFFFF|image:icon-development').image,'icon-development');
  assert.equal(resolveLibraryMark('inbox',defaultCover).image,'icon-record');
  assert.equal(resolveLibraryMark('work','#c98f5d').image,'icon-record');
  assert.deepEqual(resolveLibraryMark('inbox','#abcdef|1f331'),{kind:'emoji',emoji:'1f331'});
  assert.deepEqual(resolveLibraryMark('inbox','#abcdef|image:mountains'),{kind:'picture',image:'mountains'});
});

test('memo swipes consume one section before crossing a main tab boundary', () => {
  const target = (section: number, dx: number, dy = 0) => {
    const direction = tabSwipeDirection(dx, dy);
    return nextMemoSection(section, direction) ?? nextTabPath('/memos', direction);
  };
  assert.deepEqual([0, 1, 2].map(i => target(i, -90)), [1, 2, '/ai']);
  assert.deepEqual([2, 1, 0].map(i => target(i, 90)), [1, 0, '/']);
  assert.equal(target(1, 4), undefined);
  assert.equal(target(0, -55, 140), undefined);
});

test('drag moves the current and adjacent pages before release, including both memo edges', () => {
  for (const width of [320, 390, 768]) {
    for (const fraction of [0, .125, .5, .875, 1]) {
      const left = -width * fraction, right = -left;
      assert.deepEqual(dragPosition(0, 0, left, width), { tab: fraction, section: 0 });
      assert.deepEqual(dragPosition(1, 0, left, width), { tab: 1, section: fraction });
      assert.deepEqual(dragPosition(1, 1, right, width), { tab: 1, section: 1 - fraction });
      assert.deepEqual(dragPosition(1, 1, left, width), { tab: 1, section: 1 + fraction });
      assert.deepEqual(dragPosition(1, 0, right, width), { tab: 1 - fraction, section: 0 });
      assert.deepEqual(dragPosition(1, 2, left, width), { tab: 1 + fraction, section: 2 });
      assert.deepEqual(dragPosition(2, 2, right, width), { tab: 2 - fraction, section: 2 });
    }
  }
  assert.deepEqual(dragPosition(3, 2, -999, 390), { tab: 3, section: 2 });
  assert.deepEqual(dragPosition(1, 0, -999, 390), { tab: 1, section: 1 });
});

test('release cancels short, vertical and reversed swipes and accepts distance or a flick', () => {
  assert.equal(releaseDirection(-65, 3, -20, 390), 0);
  assert.equal(releaseDirection(140, 110, 730, 390), 0);
  assert.equal(releaseDirection(132, 5, -650, 390), 0);
  assert.equal(releaseDirection(-28, 4, -590, 390), 1);
  assert.equal(releaseDirection(103, 1, 0, 390), -1);
  assert.equal(releaseDirection(4, 0, 1200, 390), 0);
});

test('underline uses actual label widths and continuous position in both directions', () => {
  const frames = [{ x: 0, width: 34 }, { x: 44, width: 78 }, { x: 132, width: 50 }];
  assert.deepEqual(underlineFrame([], 0), { x: 0, width: 0 });
  assert.deepEqual(underlineFrame(frames, 0), { x: 2, width: 30 });
  assert.deepEqual(underlineFrame(frames, .5), { x: 24, width: 52 });
  assert.deepEqual(underlineFrame(frames, 1.5), { x: 90, width: 60 });
  assert.deepEqual(underlineFrame(frames, 2), { x: 134, width: 46 });
});

test('a second gesture inherits the moving page and can reverse it without jumping', () => {
  const start = { tab: 1, section: .7 };
  assert.deepEqual(continueDrag(1, 1, 0, 400, start), start);
  assert.ok(continueDrag(1, 1, 35, 400, start).section < start.section);
  assert.deepEqual(continueDrag(1, 1, 400, 400, start), { tab: 1, section: 0 });
  const outer = { tab: 1.25, section: 2 };
  assert.deepEqual(continueDrag(1, 2, 0, 400, outer), outer);
  assert.deepEqual(continueDrag(1, 2, -400, 400, outer), { tab: 2, section: 2 });
});

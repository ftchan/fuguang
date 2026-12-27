import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyboardBottom, memoKeyboardFrame } from '../src/ui/keyboardGeometry';
const keyboard = { screenY: 500, screenX: 0, width: 400, height: 300 };
test('toolbar follows an overlay keyboard and does not double count adjustResize', () => {
  assert.equal(keyboardBottom({ bottom: 800, width: 400 }, keyboard, 32, 4), 304);
  assert.equal(keyboardBottom({ bottom: 500, width: 400 }, keyboard, 32, 4), 4);
  assert.equal(keyboardBottom({ bottom: 480, width: 400 }, keyboard, 32, 4), 4);
});
test('hidden and floating keyboards retain the safe area position', () => {
  assert.equal(keyboardBottom({ bottom: 800, width: 400 }, undefined, 32, 4), 32);
  assert.equal(keyboardBottom({ bottom: 800, width: 400 }, { ...keyboard, width: 240 }, 32, 4), 32);
  assert.equal(keyboardBottom({ bottom: 800, width: 400 }, { ...keyboard, height: 48 }, 32, 4), 32);
});
test('a sheet docks flush with either keyboard layout', () => {
  assert.equal(keyboardBottom({ bottom: 800, width: 400 }, keyboard, 0, 0), 300);
  assert.equal(keyboardBottom({ bottom: 500, width: 400 }, keyboard, 0, 0), 0);
});

test('inline memo moves continuously with the keyboard in either direction', () => {
  for (const safeBottom of [0, 18, 34, 48]) {
    const frames = Array.from({ length: 401 }, (_, h) => memoKeyboardFrame(h, safeBottom));
    assert.deepEqual(frames[0], { progress: 0, bottom: 74 + safeBottom });
    assert.deepEqual(frames[400], { progress: 1, bottom: 408 });
    for (let h = 400; h > 0; h--) {
      const frame = memoKeyboardFrame(h, safeBottom);
      assert.deepEqual(frame, frames[h]);
      assert.ok(frame.bottom >= h + 8);
      const distance = frame.bottom - frames[h - 1].bottom;
      assert.ok(distance > 0 && distance <= 1.001);
      assert.ok(frame.progress >= frames[h - 1].progress && frame.progress <= 1);
    }
  }
});

test('floating note tools clear the gesture bar at rest and the keyboard when open', () => {
  for (const safeArea of [0, 18, 34, 48]) {
    const resting = safeArea + 12;
    const dock = (bottom: number, frame?: typeof keyboard) =>
      keyboardBottom({ bottom, width: 400 }, frame, resting, 8);
    assert.equal(dock(800) - safeArea, 12);
    assert.equal(dock(800, keyboard) - keyboard.height, 8);
    assert.equal(dock(500, keyboard), 8);
    assert.equal(dock(800, { ...keyboard, width: 200 }), resting);
  }
});

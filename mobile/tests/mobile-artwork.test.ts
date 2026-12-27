import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { builtinCoverIds } from '../src/domain/libraryCover';
import { board } from '../editor-web/mindMap';
test('Every shared cover has a local mobile graphic', () => {
  const icons = JSON.parse(readFileSync('src/ui/cover-vectors.json', 'utf8'));
  for (const id of builtinCoverIds)
    assert.ok(icons[id]?.includes('<svg') || existsSync('assets/covers/' + id + '.png'), id);
});
test('Mobile map uses the existing board envelope, text is escaped and searchable', () => {
  const { type, attrs } = board('A & B', ['<标题>', '资料']);
  assert.equal(type, 'yuCard');
  const map = JSON.parse(attrs.source);
  assert.equal(map.name, 'board');
  const root = map.value.diagramData.body[0];
  assert.equal(root.type, 'mindmap');
  assert.equal(root.html, 'A &amp; B');
  assert.equal(root.children[0].html, '&lt;标题&gt;');
  assert.match(attrs.detail, /资料/);
});

test('Android cover IDs map to full-size WebP counterparts', () => {
  const original = readFileSync('src/ui/coverPhotos.ts', 'utf8');
  const android = readFileSync('src/ui/coverPhotos.android.ts', 'utf8');
  assert.equal(android, original.replaceAll('.png', '.webp'));
  for (const [, id] of original.matchAll(/covers\/([\w-]+)\.png/g)) {
    const png = readFileSync('assets/covers/' + id + '.png');
    const webp = readFileSync('assets/covers/' + id + '.webp');
    assert.equal(webp.toString('ascii', 8, 16), 'WEBPVP8 ', id);
    assert.equal(webp.readUInt16LE(26) & 0x3fff, png.readUInt32BE(16), id);
    assert.equal(webp.readUInt16LE(28) & 0x3fff, png.readUInt32BE(20), id);
  }
});

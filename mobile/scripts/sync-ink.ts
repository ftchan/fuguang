import { readFileSync, writeFileSync } from 'node:fs';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InkIllustration } from '../../desktop/src/components/InkIllustration';

// The standalone tsx runner uses the classic JSX runtime for the desktop source.
Object.assign(globalThis, { React });
const scenes = ['file', 'folder', 'memo', 'clock', 'search', 'ai', 'trash'] as const;
const drawings = Object.fromEntries(
  scenes.map((scene) => [scene, renderToStaticMarkup(createElement(InkIllustration, { scene }))]),
);
const inbox = readFileSync(new URL('../../desktop/src/assets/lucide/inbox.svg', import.meta.url), 'utf8');
const target = new URL('../src/ui/ink-scenes.json', import.meta.url);
const output = JSON.stringify({ ...drawings, inbox }, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== output) throw new Error('请运行 npm run sync:ink -w shiye 更新插画');
} else writeFileSync(target, output);

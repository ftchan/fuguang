import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const webEntry = join(dirname(require.resolve('@10play/tentap-editor/package.json')), 'lib-web/index.mjs');
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  root: 'editor-web',
  plugins: [react(), viteSingleFile()],
  build: { outDir: 'build', emptyOutDir: true },
  resolve: { alias: [
    { find: '@10play/tentap-editor', replacement: webEntry },
    { find: '@tiptap/pm/view', replacement: webEntry },
    { find: '@tiptap/pm/state', replacement: webEntry },
    { find: 'prosemirror-view', replacement: webEntry },
    { find: 'prosemirror-state', replacement: webEntry },
  ] },
});

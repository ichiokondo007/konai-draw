import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The selection changes only through editor.select() and the elements only through
// editor.setElements(), both in src/editor/editor.ts. Every change then passes one place, where
// work that must follow each change (keeping connected arrows on their shapes, groups) can go.

const editorDir = fileURLToPath(new URL('../src/editor/', import.meta.url));
const appFile = fileURLToPath(new URL('../src/app.ts', import.meta.url));

/** The files that must not write the selection or the elements themselves. */
function files(): string[] {
  const modules = readdirSync(editorDir).filter((name) => name.endsWith('.ts') && name !== 'editor.ts');
  return [...modules.map((name) => join(editorDir, name)), appFile];
}

const WRITES: readonly { what: string; pattern: RegExp }[] = [
  { what: 'assigns selectedIds', pattern: /\bselectedIds\s*=(?!=)/ },
  { what: 'assigns state.elements', pattern: /\bstate\.elements\s*=(?!=)/ },
  // (Counted there too: a save being written tells by the count whether the drawing changed meanwhile.)
  { what: 'marks the drawing changed without editor.markChanged()', pattern: /\bstate\.dirty\s*=\s*true/ },
  { what: 'changes selectedIds in place', pattern: /\.selectedIds\.(?:add|delete|clear)\s*\(/ },
];

test('the files to check are there', () => {
  assert.ok(files().length > 2);
});

test('the scan finds a write when there is one', () => {
  const samples = ['state.selectedIds = new Set()', 'state.elements = next', 'state.selectedIds.add(id)', 'state.selectedIds.delete(id)', 'state.selectedIds.clear()', 'state.dirty = true'];
  for (const code of samples) assert.ok(WRITES.some((w) => w.pattern.test(code)), code);
  for (const code of ['state.selectedIds.has(id)', 'state.elements === next', 'editor.select([id])']) {
    assert.ok(!WRITES.some((w) => w.pattern.test(code)), code);
  }
});

test('only editor.ts writes the selection and the elements', () => {
  const wrong: string[] = [];
  for (const file of files()) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const { what, pattern } of WRITES) if (pattern.test(line)) wrong.push(`${file}:${i + 1} ${what}`);
    });
  }
  assert.deepEqual(wrong, []);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

// The editor modules share one editor object (src/editor/editor.ts) and reach each other only
// through it. A module importing a sibling would bring back the tangle of calls app.ts had and,
// sooner or later, a circular import.

const editorDir = fileURLToPath(new URL('../src/editor/', import.meta.url));
const appFile = fileURLToPath(new URL('../src/app.ts', import.meta.url));
const modules = () => readdirSync(editorDir).filter((name) => name.endsWith('.ts'));

/** Every module specifier in the file: static imports and exports, bare imports and import(). */
function specifiers(code: string): string[] {
  const found = [
    ...code.matchAll(/\b(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g),
    ...code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g),
    ...code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g),
  ];
  return found.map((m) => m[1]);
}

test('the editor modules are there', () => {
  assert.ok(modules().includes('editor.ts'));
  assert.ok(modules().length > 1);
});

test('editor modules import no sibling but editor.ts, and never the entry', () => {
  const wrong: string[] = [];
  for (const name of modules()) {
    const file = join(editorDir, name);
    const found = specifiers(readFileSync(file, 'utf8'));
    // Every module needs the editor (or, for editor.ts, the core): an empty list means the scan is broken.
    assert.ok(found.length > 0, `${name}: no imports found`);
    for (const spec of found) {
      if (!spec.startsWith('.')) continue;
      const target = resolve(dirname(file), spec);
      const sibling = dirname(target) === resolve(editorDir) && basename(target) !== 'editor.ts';
      if (sibling || target === appFile) wrong.push(`${name} imports ${spec}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('the scan sees the import forms it checks', () => {
  const code = "import { a } from './a.ts';\nimport type { B } from \"./b.ts\";\nexport { c } from './c.ts';\nimport './d.ts';\nconst e = import('./e.ts');";
  assert.deepEqual(specifiers(code), ['./a.ts', './b.ts', './c.ts', './d.ts', './e.ts']);
});

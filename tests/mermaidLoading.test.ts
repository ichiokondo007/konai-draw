// Mermaid's packages failing to load once, then loading: in a file of its own, as what is loaded stays loaded.
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMermaid, mermaidLoaded, renderMermaid } from '../src/core/mermaidEngine.ts';

test('a load that failed is said, and the next one tries again', async () => {
  let failing = true, asked = 0;
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '@mermaid-js/diagram-er') { asked++; if (failing) throw new Error('no such file'); }
      return next(specifier, context);
    },
  });
  await assert.rejects(loadMermaid(), /no such file/);
  assert.equal(mermaidLoaded(), false);
  const r = renderMermaid('flowchart LR\n  a --> b');
  assert.deepEqual([r.ok, !r.ok && r.code], [false, 'not-loaded']);
  failing = false;
  await loadMermaid();
  assert.equal(asked, 2);
  assert.equal(mermaidLoaded(), true);
  assert.equal(renderMermaid('erDiagram\n  A ||--o{ B : has').ok, true);
});

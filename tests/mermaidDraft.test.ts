// A text being written in the Mermaid editor, as the app keeps it with the drawing's work (core/mermaidDraft.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftElement, readMermaidDraft } from '../src/core/mermaidDraft.ts';
import { createUndrawnMermaid } from '../src/core/mermaidElement.ts';
import { parse, serialize } from '../src/core/scene.ts';

test('a text being written is read as it was kept; what is none is dropped', () => {
  const draft = { element: 'm1', text: 'flowchart LR\n  a', from: 'flowchart LR' };
  assert.deepEqual(readMermaidDraft({ ...draft, more: 1 }), draft);
  assert.deepEqual(readMermaidDraft({ text: 'x', from: '' }), { text: 'x', from: '' });
  assert.deepEqual(readMermaidDraft({ element: 3, text: 'x', from: 'y' }), { text: 'x', from: 'y' });
  for (const none of [undefined, null, 'x', [], {}, { text: 'x' }, { from: 'x' }, { text: 1, from: 'x' }]) assert.equal(readMermaidDraft(none), null, JSON.stringify(none));
});

test('it goes on as a change of its diagram only while that is as it was; else as a new one', () => {
  const m = { ...createUndrawnMermaid('flowchart LR\r\n  a', 0, 0), id: 'm1' };
  assert.equal(draftElement({ element: 'm1', text: 'x', from: 'flowchart LR\n  a' }, [m]), 'm1', 'line ends make no difference');
  assert.equal(draftElement({ element: 'm1', text: 'x', from: 'flowchart TB' }, [m]), null, 'changed since');
  assert.equal(draftElement({ element: 'gone', text: 'x', from: m.code }, [m]), null);
  assert.equal(draftElement({ text: 'x', from: m.code }, [m]), null);
});

test('a file that holds one (put there by hand) is read without it', () => {
  const text = serialize([], { mermaidDraft: { text: 'x', from: '' } } as object);
  const got = parse(text);
  assert.ok(got.ok && !('mermaidDraft' in got.appState));
});

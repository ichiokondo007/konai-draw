// The saved-file format safety net: a committed sample file must survive parse/serialize byte for byte,
// and every field of every element kind (all optional fields filled) must survive a round trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse, serialize } from '../src/core/scene.ts';
import { ELEMENT_TYPES } from '../src/core/elements.ts';
import { SAMPLE_APP_STATE, SAMPLE_FILES, SAMPLE_PATH, fullElements, makeSample } from './fixtures/makeAllElements.ts';

// The sample is exactly what `serialize` returns: no trailing newline (see makeAllElements.ts).
const readSample = (): string => readFileSync(SAMPLE_PATH, 'utf8');

test('sample file round-trips byte for byte', () => {
  const sample = readSample();
  const r = parse(sample);
  assert.ok(r.ok);
  assert.equal(serialize(r.elements, r.appState, r.files), sample);
});

test('sample file matches its generator', () => {
  assert.equal(makeSample(), readSample(), 'run `node tests/fixtures/makeAllElements.ts` after an intended file-format change');
});

test('every field of every element kind survives a round trip', () => {
  // All together: a connector's bindings only survive alongside the shapes it is bound to.
  const all = Object.entries(fullElements());
  const r = parse(serialize(all.map(([, el]) => el), SAMPLE_APP_STATE, SAMPLE_FILES));
  assert.ok(r.ok);
  assert.equal(r.elements.length, all.length);
  all.forEach(([name, el], i) => assert.deepEqual(r.elements[i], el, name));
});

test('the full elements cover every element type', () => {
  const types = new Set(Object.values(fullElements()).map((el) => el.type));
  assert.deepEqual([...ELEMENT_TYPES].filter((t) => !types.has(t)), []);
});

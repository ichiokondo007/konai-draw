import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cssColor } from '../src/core/cssColor.ts';

test('a colour however CSS writes it', () => {
  const cases: [string, string | null][] = [
    ['#abc', '#aabbcc'], ['#AABBCC', '#aabbcc'], ['#abcf', '#aabbcc'], ['#ff000080', '#ff7f7f'], ['#ff000000', 'transparent'], ['transparent', 'transparent'],
    ['LightYellow', '#ffffe0'], ['aliceblue', '#f0f8ff'], ['yellowgreen', '#9acd32'], ['rgb(1, 2, 3)', '#010203'], ['rgb(100% 0% 0%)', '#ff0000'], ['rgba(0,0,0,0.5)', '#808080'], ['rgb(0 0 0 / 50%)', '#808080'],
    ['hsl(0, 100%, 50%)', '#ff0000'], ['hsl(120deg 100% 25%)', '#008000'], ['hsl(240, 100%, 50%)', '#0000ff'], ['hsla(0,0%,0%,0)', 'transparent'],
    ['', null], ['#ab', null], ['#abcde', null], ['nocolour', null], ['constructor', null], ['rgb(1,2)', null], ['rgb(a,b,c)', null], ['var(--x)', null], ['color(srgb 1 0 0)', null],
  ];
  for (const [given, want] of cases) assert.equal(cssColor(given), want, given);
  assert.equal(cssColor(null), null);
});

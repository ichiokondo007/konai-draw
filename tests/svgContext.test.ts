import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSvgContext, isSvgOfOurs, SVG_MARK } from '../src/core/svgContext.ts';

const measure = (text: string, font: string, baseline: string) => {
  const size = Number(/([\d.]+)px/.exec(font)?.[1] ?? 10);
  return { width: [...text].length * size * 0.5, drop: baseline === 'middle' ? size * 0.3 : 0 };
};
// The context as the drawing code sees it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const make = (): any => createSvgContext(measure);

test('svg: a path stroked is a path with the line\'s look, in the transform in force', () => {
  const c = make();
  c.setTransform(2, 0, 0, 2, 10, 20);
  c.strokeStyle = '#1e1e1e'; c.lineWidth = 2; c.setLineDash([8, 8]); c.lineCap = 'round';
  c.beginPath(); c.moveTo(0, 0); c.lineTo(10, 0); c.bezierCurveTo(1, 2, 3, 4, 5, 6); c.stroke();
  const out: string = c.svg(100, 50);
  assert.match(out, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="100" height="50" viewBox="0 0 100 50">/);
  assert.match(out, /<path d="M0 0 L10 0 C1 2 3 4 5 6" fill="none" stroke="#1e1e1e" stroke-width="2" stroke-linecap="round" stroke-dasharray="8 8" transform="matrix\(2 0 0 2 10 20\)"\/>/);
});

test('svg: save and restore keep the look and the transform; translate and rotate add up', () => {
  const c = make();
  c.save(); c.translate(10, 10); c.rotate(Math.PI / 2); c.fillStyle = '#ff0000'; c.globalAlpha = 0.5;
  c.fillRect(0, 0, 4, 2);
  c.restore();
  c.fillRect(0, 0, 1, 1);
  const out: string = c.svg(10, 10);
  assert.match(out, /<path d="M0 0H4V2H0Z" fill="#ff0000" transform="matrix\(0 1 -1 0 10 10\)" opacity="0.5"\/>/);
  assert.match(out, /<path d="M0 0H1V1H0Z" fill="#000000"\/>/);
});

test('svg: a colour a canvas would not take leaves the one before; transparent and none paint nothing; rgba is a colour and an opacity', () => {
  const c = make();
  c.fillStyle = '#00ff00'; c.fillStyle = '';
  assert.equal(c.fillStyle, '#00ff00');
  c.fillStyle = 'transparent'; c.fillRect(0, 0, 1, 1);
  c.strokeStyle = 'none'; c.strokeRect(0, 0, 1, 1);
  c.fillStyle = 'rgba(15, 118, 110, 0.25)'; c.fillRect(0, 0, 2, 2);
  const out: string = c.svg(10, 10);
  assert.equal((out.match(/<path/g) ?? []).length, 1);
  assert.match(out, /fill="rgb\(15,118,110\)" fill-opacity="0.25"/);
});

test('svg: a text is a text on its writing line, its width held, its font and anchor said; what it says is escaped', () => {
  const c = make();
  c.font = 'italic bold 20px "Klee One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#123456';
  c.fillText('a<b &\u0001 c', 50, 30);
  const out: string = c.svg(100, 60);
  // middle: the writing line is where the measure says, 6 below.
  assert.match(out, /<text x="50" y="36" font-family="&quot;Klee One&quot;, sans-serif" font-size="20" font-weight="bold" font-style="italic" fill="#123456" text-anchor="middle" textLength="80" lengthAdjust="spacingAndGlyphs" xml:space="preserve">a&lt;b &amp; c<\/text>/);
  assert.equal(c.measureText('abcd').width, 40);
});

test('svg: a clip is a clipPath the things drawn inside it name; a multiply is a blend; restore ends both', () => {
  const c = make();
  c.save();
  c.clip({ svgPath: 'M0 0H5V5H0Z' }, 'evenodd');
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = '#ffec99'; c.fill({ svgPath: 'M1 1H2V2H1Z' }, 'evenodd');
  c.restore();
  c.fillRect(0, 0, 1, 1);
  const out: string = c.svg(10, 10);
  assert.match(out, /<defs><clipPath id="kd-clip1"><path d="M0 0H5V5H0Z" clip-rule="evenodd"\/><\/clipPath><\/defs>/);
  assert.match(out, /<path d="M1 1H2V2H1Z" fill="#ffec99" fill-rule="evenodd" style="mix-blend-mode:multiply" clip-path="url\(#kd-clip1\)"\/>/);
  assert.match(out, /<path d="M0 0H1V1H0Z" fill="#000000"\/>/);
});

test('svg: a clip stays where it was set — SVG reads it in the coordinates of the thing it cuts, so it is moved back by that thing\'s transform', () => {
  const c = make();
  c.setTransform(1, 0, 0, 1, 16, 16);
  c.clip({ svgPath: 'M0 0H5V5H0Z' });
  // In the same transform: the clip's path needs none (the thing's own carries both).
  c.fillRect(0, 0, 9, 9);
  // In another: the clip is still at 16,16 on the page, the thing at 20,20 and twice the size.
  c.setTransform(2, 0, 0, 2, 20, 20);
  c.fillRect(0, 0, 9, 9);
  c.fillRect(1, 1, 2, 2);
  const out: string = c.svg(40, 40);
  assert.match(out, /<clipPath id="kd-clip1"><path d="M0 0H5V5H0Z"\/><\/clipPath>/);
  assert.match(out, /<clipPath id="kd-clip2"><path d="M0 0H5V5H0Z" transform="matrix\(0.5 0 0 0.5 -2 -2\)"\/><\/clipPath>/);
  assert.match(out, /<path d="M0 0H9V9H0Z" fill="#000000" transform="matrix\(1 0 0 1 16 16\)" clip-path="url\(#kd-clip1\)"\/>/);
  assert.equal((out.match(/clip-path="url\(#kd-clip2\)"/g) ?? []).length, 2);
  assert.equal((out.match(/<clipPath /g) ?? []).length, 2);
});

test('svg: a whole circle is two half arcs; a round rectangle has its corners; a picture is an image by its address', () => {
  const c = make();
  c.beginPath(); c.arc(10, 10, 5, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.roundRect(0, 0, 20, 10, 3); c.fill();
  c.drawImage({ src: 'data:image/png;base64,AAAA' }, 1, 2, 3, 4);
  const out: string = c.svg(30, 30);
  assert.match(out, /<path d="M15 10A5 5 0 1 1 5 10A5 5 0 1 1 15 10Z"/);
  assert.match(out, /M3 0H17A3 3 0 0 1 20 3V7A3 3 0 0 1 17 10H3A3 3 0 0 1 0 7V3A3 3 0 0 1 3 0Z/);
  assert.match(out, /<image href="data:image\/png;base64,AAAA" x="1" y="2" width="3" height="4" preserveAspectRatio="none"\/>/);
});

test('svg: a shadow is the same shape moved and blurred under it; what is cut out masks what was drawn before', () => {
  const c = make();
  c.setTransform(2, 0, 0, 2, 0, 0);
  c.save();
  c.shadowColor = 'rgba(0, 0, 0, 0.22)'; c.shadowBlur = 16; c.shadowOffsetY = 6; c.fillStyle = '#fff3bf';
  c.beginPath(); c.rect(0, 0, 10, 10); c.fill();
  c.restore();
  c.save(); c.globalCompositeOperation = 'destination-out'; c.fillRect(2, 2, 3, 3); c.restore();
  c.fillRect(0, 0, 1, 1);
  const out: string = c.svg(40, 40);
  assert.match(out, /<filter id="kd-shadow1"[^>]*><feGaussianBlur stdDeviation="4"\/><\/filter>/);
  assert.match(out, /<path d="M0 0H10V10H0Z" transform="matrix\(2 0 0 2 0 6\)" fill="rgb\(0,0,0\)" fill-opacity="0.22" filter="url\(#kd-shadow1\)"\/>/);
  const cut = out.indexOf('<g mask="url(#kd-cut2)">'), end = out.indexOf('</g>');
  assert.ok(cut >= 0 && end > cut);
  // The shadow and the paper are under the mask; what came after is not.
  assert.ok(out.indexOf('fill="#fff3bf"') > cut && out.indexOf('fill="#fff3bf"') < end);
  assert.ok(out.lastIndexOf('M0 0H1V1H0Z') > end);
});

test('svg: every export has the mark by which a file konai-draw wrote is known', () => {
  const out: string = make().svg(1, 1);
  assert.ok(out.includes(SVG_MARK));
  assert.ok(isSvgOfOurs(out));
  assert.ok(!isSvgOfOurs('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
});

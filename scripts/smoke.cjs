// Smoke test: starts the real app with a throwaway profile, draws with synthetic input,
// saves a screenshot and prints the resulting state. Run: npx electron scripts/smoke.cjs <out.png>
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const out = process.argv[2] || path.join(os.tmpdir(), 'konai-smoke.png');
const profile = process.env.KONAI_PROFILE || fs.mkdtempSync(path.join(os.tmpdir(), 'konai-smoke-'));
app.setPath('userData', profile);
require('../main.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  await sleep(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  const problems = [];
  wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') problems.push(`${e.level}: ${e.message}`); });
  const js = (code) => wc.executeJavaScript(code);
  const key = async (k) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode: k });
    wc.sendInputEvent({ type: 'char', keyCode: k });
    wc.sendInputEvent({ type: 'keyUp', keyCode: k });
    await sleep(60);
  };
  const drag = async (points) => {
    const [x0, y0] = points[0];
    wc.sendInputEvent({ type: 'mouseMove', x: x0, y: y0 });
    wc.sendInputEvent({ type: 'mouseDown', x: x0, y: y0, button: 'left', clickCount: 1 });
    for (const [x, y] of points.slice(1)) {
      wc.sendInputEvent({ type: 'mouseMove', x, y, button: 'left' });
      await sleep(15);
    }
    const [x1, y1] = points[points.length - 1];
    wc.sendInputEvent({ type: 'mouseUp', x: x1, y: y1, button: 'left', clickCount: 1 });
    await sleep(120);
  };
  const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);

  if (process.env.KONAI_STEP !== 'restore') {
    await key('r'); await drag([[320, 180], [400, 220], [520, 300]]);
    await click('[data-prop="backgroundColor"] [data-value="#ffc9c9"]');
    await click('[data-prop="fillStyle"] [data-value="hachure"]');
    await key('o'); await drag([[640, 180], [700, 240], [820, 310]]);
    await click('[data-prop="fillStyle"] [data-value="cross-hatch"]');
    await click('[data-prop="backgroundColor"] [data-value="#a5d8ff"]');
    await key('a'); await drag([[530, 240], [580, 242], [630, 245]]);
    await key('d'); await drag([[330, 380], [400, 430], [480, 500]]);
    await click('[data-prop="roughness"] [data-value="2"]');
    await key('l'); await drag([[540, 400], [600, 430], [700, 470]]);
    await click('[data-prop="strokeStyle"] [data-value="dashed"]');
    await key('p');
    const wave = []; for (let i = 0; i <= 40; i++) wave.push([760 + i * 5, 430 + Math.sin(i / 4) * 30]);
    await drag(wave);
    await key('t');
    wc.sendInputEvent({ type: 'mouseDown', x: 330, y: 580, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: 330, y: 580, button: 'left', clickCount: 1 });
    await sleep(200);
    await js(`(() => { const t = document.getElementById('text-editor'); t.value = 'てがき test'; t.dispatchEvent(new Event('input')); })()`);
    await key('Escape');
    await key('v');
    // Select the rectangle by its edge so the screenshot shows the selection box and style panel.
    wc.sendInputEvent({ type: 'mouseDown', x: 320, y: 240, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: 320, y: 240, button: 'left', clickCount: 1 });
    await sleep(1500); // let autosave run
  }
  if (process.env.KONAI_STEP === 'restore') {
    // Editing checks on the restored drawing: resize by a handle, undo, erase.
    const size = () => js(`(() => { const r = window.__konaiDebug.state.elements.find(e => e.type === 'rectangle'); return r.width + 'x' + r.height; })()`);
    wc.sendInputEvent({ type: 'mouseDown', x: 320, y: 240, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: 320, y: 240, button: 'left', clickCount: 1 });
    await sleep(100);
    await drag([[520, 300], [540, 320], [560, 340]]);
    console.log('RESIZED ' + await size());
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'z', modifiers: ['control'] });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'z', modifiers: ['control'] });
    await sleep(100);
    console.log('UNDONE ' + await size());
    await key('e'); await drag([[600, 420], [620, 436], [640, 446]]);
    console.log('LINES ' + await js(`window.__konaiDebug.state.elements.filter(e => e.type === 'line').length`));
    await key('v');
  }
  const summary = await js(`(() => { const d = window.__konaiDebug; return JSON.stringify({
    elements: d.state.elements.map(e => e.type + ' ' + Math.round(e.x) + ',' + Math.round(e.y) + ' ' + Math.round(e.width) + 'x' + Math.round(e.height) + ' bg=' + e.backgroundColor + ' fill=' + e.fillStyle + ' rough=' + e.roughness + (e.text ? ' "' + e.text + '"' : '') + (e.points ? ' pts=' + e.points.length : '')),
    tool: d.state.tool, selected: d.state.selectedIds.size, currentStyle: d.state.currentStyle,
    canUndo: d.history.canUndo(), panelHidden: document.getElementById('style-panel').hidden,
    fillSectionHidden: document.querySelector('[data-section=fillStyle]').hidden, title: document.title }) })()`);
  console.log('STATE ' + summary);
  const image = await wc.capturePage();
  fs.writeFileSync(out, image.toPNG());
  console.log('SCREENSHOT ' + out);
  console.log('PROFILE ' + profile);
  console.log('PROBLEMS ' + JSON.stringify(problems));
  app.quit();
});

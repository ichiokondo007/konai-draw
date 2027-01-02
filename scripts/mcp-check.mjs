// Checks the MCP server end to end over stdio, as Claude Code would talk to it: node out/mcp.cjs, and
// konai-draw --mcp (the repository's electron). Build first (npm run build). Prints ok / FAIL lines.
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// What the server must name as its version: package.json's with the commit, as scripts/build.mjs works it out.
const { buildSource, collectBuildInfo, commitExpected } = await import('./buildInfo.ts');
const { buildVersion } = await import('../src/core/buildInfo.ts');
const EXPECTED_BUILD = collectBuildInfo(buildSource(ROOT));
const EXPECTED_VERSION = buildVersion(EXPECTED_BUILD);
const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(name);
};
// On GitHub Actions and in a repository the build must have found its commit: one that went missing would else pass.
check('the build knows its commit', EXPECTED_BUILD.commit !== '' || !commitExpected(buildSource(ROOT)), JSON.stringify(EXPECTED_BUILD));

/** A JSON-RPC session with a server process: send a request, wait for its answer. */
/** A server ended as a client ends it: its input closed (it then ends by itself — on Windows the server is a child of the program started, and only this reaches it), stopped if it has not ended shortly after. */
const ended = (child) => new Promise((done) => {
  if (child.exitCode !== null) return done();
  const t = setTimeout(() => { child.kill(); done(); }, 5000);
  child.once('exit', () => { clearTimeout(t); done(); });
  child.stdin.end();
});
/** A scratch folder taken away; on Windows a program that just ended may hold it for a moment — tried again, and no failure of the check. */
const cleared = (dir) => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch { /* left to the system's cleaning */ } };

function session(cmd, args, cwd, env) {
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', stderr = '', next = 1;
  const waiting = new Map();
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { stderr += `[not JSON on stdout] ${line}\n`; continue; }
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  child.stderr.on('data', (d) => { stderr += d; });
  const request = (method, params, timeout = 60000) => new Promise((resolve) => {
    const id = next++;
    const timer = setTimeout(() => { waiting.delete(id); resolve({ error: { message: `no answer to ${method} in ${timeout} ms` } }); }, timeout);
    waiting.set(id, (m) => { clearTimeout(timer); resolve(m); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  const call = async (name, args, timeout) => (await request('tools/call', { name, arguments: args }, timeout)).result;
  return { request, notify, call, close: () => ended(child), stderr: () => stderr };
}

async function run(label, cmd, args, { full = true } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'konai-mcp-check-'));
  // A throwaway user data folder with no library: the owner's settings are never read.
  // (KONAI_MCP_DEBUG: on Windows the app notes what its standard input and output are, for when it does not answer.)
  const note = join(work, '.mcp-debug.txt');
  const s = session(cmd, args, work, { KONAI_USER_DATA: join(work, '.userdata'), KONAI_MCP_DEBUG: note });
  try {
    const init = await s.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-check', version: '1' } });
    check(`${label}: initialize`, init.result?.serverInfo?.name === 'konai-draw', JSON.stringify(init.error ?? '') + s.stderr().slice(0, 300) + (existsSync(note) ? ` [${readFileSync(note, 'utf8').trim()}]` : ''));
    // The version it names is this build's: package.json's, with the commit (worked out here again, not read from out/).
    const toldVersion = init.result?.serverInfo?.version ?? '';
    check(`${label}: names its version and build`, toldVersion === EXPECTED_VERSION, `${toldVersion} (expected ${EXPECTED_VERSION})`);
    s.notify('notifications/initialized', {});
    const list = await s.request('tools/list', {});
    const names = (list.result?.tools ?? []).map((t) => t.name).sort();
    // The instructions reach the model whole (Claude Code gives it their first 4,096 characters), with the kinds of Mermaid named as they are drawn; the guide has the rest.
    const told = init.result?.instructions ?? '';
    const part = /^\{op:"mermaid".*$/m.exec(told)?.[0] ?? '';
    const describeTakes = Object.keys((list.result?.tools ?? []).find((t) => t.name === 'describe')?.inputSchema?.properties ?? {});
    check(`${label}: the instructions are at most 3,800 characters and name the Mermaid diagrams that are drawn, and describe takes the file alone`, told.length > 0 && told.length <= 3800 && ['flowchart', 'sequenceDiagram', 'erDiagram', 'mindmap', 'stateDiagram', 'classDiagram'].every((k) => part.includes(k)) && describeTakes.join() === 'file', `${told.length} characters; ${part}; describe: ${describeTakes.join()}`);
    check(`${label}: tools/list has the eight tools`, JSON.stringify(names) === JSON.stringify(['apply_ops', 'describe', 'export', 'guide', 'list_icons', 'list_templates', 'render', 'undo']), JSON.stringify(names));
    const manual = await s.call('guide', {}), pins = await s.call('guide', { topic: 'ports' }), noTopic = await s.call('guide', { topic: 'nothing' });
    check(`${label}: guide gives the whole manual, or a part; an unknown one is refused with the parts there are`, !manual?.isError && manual.content[0].text.length > 10000 && !pins?.isError && manual.content[0].text.includes(pins.content[0].text) && pins.content[0].text.includes('fromPort') && noTopic?.isError === true && noTopic.content[0].text.includes('ports'), JSON.stringify([pins, noTopic]).slice(0, 400));
    if (!full) return;
    const applied = await s.call('apply_ops', { file: 'check.konai', ops: [
      { op: 'create', ref: 'a', element: { type: 'rectangle', x: 0, y: 0, labels: { center: 'API' }, style: { preset: 'card', color: 'skyBlue' } } },
      { op: 'create', ref: 'b', element: { type: 'ellipse', x: 400, y: 0, labels: { center: 'DB' } } },
      { op: 'connect', from: 'a', to: 'b', fromSide: 'right', toSide: 'left', label: 'SQL' },
    ] });
    const data = applied && !applied.isError ? JSON.parse(applied.content[0].text) : null;
    check(`${label}: apply_ops makes the drawing`, !!data && data.ids.length === 3 && data.warnings.length === 0, JSON.stringify(applied));
    const described = await s.call('describe', { file: 'check.konai' });
    const scene = described && !described.isError ? JSON.parse(described.content[0].text) : null;
    check(`${label}: describe reads it back`, !!scene && scene.elements.length === 3 && scene.revision === data?.revision, JSON.stringify(described).slice(0, 300));
    // Auto layout: everything made at 0, 0, a frame round two of them, then one layout.
    const box = (ref, label) => ({ op: 'create', ref, element: { type: 'rectangle', x: 0, y: 0, labels: { center: label } } });
    const laidOut = await s.call('apply_ops', { file: 'layout.konai', ops: [
      box('web', 'Web'), box('api1', 'API 1'), box('api2', 'API 2'), box('db', 'DB'),
      { op: 'create', ref: 'app', element: { type: 'rectangle', contains: ['api1', 'api2'], labels: { topLeft: 'APP' } } },
      { op: 'connect', from: 'web', to: 'api1' }, { op: 'connect', from: 'web', to: 'api2' }, { op: 'connect', from: 'api1', to: 'db' }, { op: 'connect', from: 'web', to: 'db' },
      { op: 'layout', ids: ['web', 'app', 'api1', 'api2', 'db'] },
    ] });
    const laid = laidOut && !laidOut.isError ? JSON.parse(laidOut.content[0].text) : null;
    check(`${label}: apply_ops with layout places boxes made at 0, 0 with no warnings`, !!laid && laid.warnings.length === 0, JSON.stringify(laidOut).slice(0, 400));
    // Curves: an arrow bent round a box between, and a cloud drawn round things; rendered twice, the same picture.
    const curved = await s.call('apply_ops', { file: 'curves.konai', ops: [
      { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, labels: { center: 'A' } } }, { op: 'create', element: { type: 'rectangle', key: 'm', x: 260, y: 0, labels: { center: 'M' } } },
      { op: 'create', element: { type: 'rectangle', key: 'b', x: 520, y: 0, labels: { center: 'B' } } },
      { op: 'connect', key: 'bent', from: 'a', to: 'b', route: 'curve', via: [[340, -90]] },
      { op: 'create', element: { type: 'freeshape', key: 'sky', contains: ['a', 'm', 'b', 'bent'], labels: { top: 'Cloud' } } },
    ] });
    const curvedData = curved && !curved.isError ? JSON.parse(curved.content[0].text) : null;
    const curvedScene = JSON.parse((await s.call('describe', { file: 'curves.konai' })).content[0].text).elements;
    const bent = curvedScene.find((e) => e.key === 'bent'), sky = curvedScene.find((e) => e.key === 'sky');
    const pictureOf = async () => (await s.call('render', { file: 'curves.konai' })).content.find((c) => c.type === 'image')?.data;
    const [once, twice] = [await pictureOf(), await pictureOf()];
    check(`${label}: a curve led through a point and a cloud round things: no warnings, describe shows via and the outline, drawn the same twice`, !!curvedData && curvedData.warnings.length === 0
      && bent?.route === 'curve' && JSON.stringify(bent?.via) === '[[340,-90]]' && sky?.form === 'curve' && sky?.points.length >= 6 && curvedScene[0].key === 'sky' && !!once && once === twice, JSON.stringify(curved).slice(0, 400));
    // A cloud as a diagram's group: laid out round its members, the one outside clear of it; given again, nothing moves.
    const cloudy = { op: 'diagram', layout: 'LR', nodes: [{ key: 'user', label: 'User', shape: 'person' }, { key: 'web', label: 'Web' }, { key: 'db', label: 'DB', shape: 'cylinder' }],
      edges: [{ from: 'user', to: 'web' }, { from: 'web', to: 'db' }], groups: [{ key: 'inside', label: 'Cloud', members: ['web', 'db'], shape: 'cloud' }] };
    const clouded = await s.call('apply_ops', { file: 'cloud.konai', ops: [cloudy] });
    const cloudedData = clouded && !clouded.isError ? JSON.parse(clouded.content[0].text) : null;
    const cloudScene = async () => JSON.parse((await s.call('describe', { file: 'cloud.konai' })).content[0].text).elements;
    const sceneOnce = await cloudScene();
    await s.call('apply_ops', { file: 'cloud.konai', ops: [cloudy] });
    const sceneTwice = await cloudScene();
    const inside = sceneOnce.find((e) => e.key === 'inside'), userBox = sceneOnce.find((e) => e.key === 'user');
    check(`${label}: a diagram group with shape cloud is a cloud round its members, behind them, the rest clear of it; given again nothing moves`, !!cloudedData && cloudedData.warnings.length === 0 && inside?.form === 'curve'
      && sceneOnce.indexOf(inside) < sceneOnce.findIndex((e) => e.key === 'web') && userBox.x + userBox.width < Math.min(...inside.points.map((p) => p[0])) && JSON.stringify(sceneOnce) === JSON.stringify(sceneTwice), JSON.stringify(clouded).slice(0, 400));
    // One diagram, no coordinates; a second one adds to it by key.
    const drawn = await s.call('apply_ops', { file: 'diagram.konai', ops: [{ op: 'diagram', layout: 'LR',
      nodes: [{ key: 'web', label: 'Web' }, { key: 'api1', label: 'API 1' }, { key: 'api2', label: 'API 2' }, { key: 'db', label: 'DB', shape: 'ellipse' }],
      edges: [{ from: 'web', to: 'api1' }, { from: 'web', to: 'api2' }, { from: 'api1', to: 'db' }, { from: 'api2', to: 'db' }],
      groups: [{ key: 'app', label: 'APP', members: ['api1', 'api2'] }] }] });
    const drawnData = drawn && !drawn.isError ? JSON.parse(drawn.content[0].text) : null;
    check(`${label}: apply_ops with a diagram draws boxes, lines and a frame with no warnings`, !!drawnData && drawnData.warnings.length === 0 && Object.keys(drawnData.refs).length === 9, JSON.stringify(drawn).slice(0, 400));
    const more = await s.call('apply_ops', { file: 'diagram.konai', ops: [{ op: 'diagram', nodes: [{ key: 'cache', label: 'Redis' }], edges: [{ from: 'api1', to: 'cache' }] }] });
    const keyed = await s.call('describe', { file: 'diagram.konai' });
    const keyedScene = keyed && !keyed.isError ? JSON.parse(keyed.content[0].text) : null;
    const xOf = (key) => keyedScene?.elements.find((e) => e.key === key)?.x;
    check(`${label}: a second diagram adds by key, in the saved direction; describe shows the keys`, !more?.isError && !!keyedScene && keyedScene.elements.length === 11 && keyedScene.elements.filter((e) => e.key).length === 11 && xOf('web') < xOf('api1') && xOf('api1') < xOf('cache'), JSON.stringify(more).slice(0, 300));
    // Box shapes: a diagram that says roles by shape; describe names each box by its shape.
    const shaped = await s.call('apply_ops', { file: 'shapes.konai', ops: [{ op: 'diagram', layout: 'LR',
      nodes: [{ key: 'user', label: 'User', shape: 'person' }, { key: 'net', label: 'Internet', shape: 'cloud' }, { key: 'api', label: 'API' }, { key: 'db', label: 'orders', shape: 'cylinder' },
        { key: 'start', label: 'Start', shape: 'pill' }, { key: 'in', label: 'Read', shape: 'parallelogram' }, { key: 'prep', label: 'Prepare', shape: 'hexagon' }, { key: 'hand', label: 'By hand', shape: 'trapezoid' }, { key: 'doc', label: 'Invoice', shape: 'document' }, { key: 'warn', label: 'Check', shape: 'triangle' }],
      edges: [{ from: 'user', to: 'net' }, { from: 'net', to: 'api' }, { from: 'api', to: 'db' }, { from: 'start', to: 'in' }, { from: 'in', to: 'prep' }, { from: 'prep', to: 'hand' }, { from: 'hand', to: 'doc' }, { from: 'doc', to: 'warn' }] }] });
    const shapedData = shaped && !shaped.isError ? JSON.parse(shaped.content[0].text) : null;
    const shapedScene = await s.call('describe', { file: 'shapes.konai' });
    const kinds = shapedScene && !shapedScene.isError ? JSON.parse(shapedScene.content[0].text).elements.filter((e) => e.key && !e.key.includes('>')).map((e) => e.type).sort().join() : '';
    check(`${label}: a diagram with the nine added shapes has no warnings, and describe names them`, !!shapedData && shapedData.warnings.length === 0 && kinds === 'cloud,cylinder,document,hexagon,parallelogram,person,pill,rectangle,trapezoid,triangle', `${kinds} ${JSON.stringify(shaped).slice(0, 300)}`);
    // A triangle's direction: with the shape in one set, and in a diagram's node; describe shows it.
    const turnedTo = await s.call('apply_ops', { file: 'shapes.konai', ops: [{ op: 'update', id: 'api', set: { shape: 'triangle', direction: 'left' } }, { op: 'diagram', layout: 'keep', nodes: [{ key: 'warn', direction: 'down' }, { key: 'new', label: 'Next', shape: 'triangle', direction: 'right' }] }] });
    const turnedScene = await s.call('describe', { file: 'shapes.konai' });
    const ways = turnedScene && !turnedScene.isError ? JSON.parse(turnedScene.content[0].text).elements.filter((e) => e.type === 'triangle').map((e) => `${e.key}:${e.direction ?? 'up'}`).sort().join() : '';
    check(`${label}: a triangle's direction goes with its shape in one update and in a diagram's node, and describe shows it`, !turnedTo?.isError && ways === 'api:left,new:right,warn:down', `${ways} ${JSON.stringify(turnedTo).slice(0, 300)}`);
    // A Mermaid text is one element: given again with its key it is changed in place; describe gives the text; what cannot be drawn is refused with its line.
    const flow = 'flowchart LR\n  user([User]) --> api[API]\n  api --> db[(Orders)]';
    const textOf = (r) => r?.content?.[0]?.text ?? '';
    const mermaidOp = (more) => s.call('apply_ops', { file: 'mermaid.konai', ops: [{ op: 'mermaid', ...more }] });
    const mermaidEls = async () => JSON.parse(textOf(await s.call('describe', { file: 'mermaid.konai' })) || 'null')?.elements ?? [];
    const read = await mermaidOp({ key: 'plan', text: flow });
    const [placed, ...others] = await mermaidEls();
    check(`${label}: apply_ops with mermaid makes one element of a text, and describe gives its kind and text`, !read?.isError && JSON.parse(textOf(read)).warnings.length === 0 && others.length === 0
      && placed?.type === 'mermaid' && placed.key === 'plan' && placed.kind === 'flowchart' && placed.text === flow && placed.width > 300, `${textOf(read)} ${JSON.stringify(placed)}`.slice(0, 400));
    const longer = `${placed?.text}\n  api --> cache[(Cache)]`;
    const reread = await mermaidOp({ key: 'plan', text: longer });
    const [changed, ...second] = await mermaidEls();
    check(`${label}: the text given back, changed, with its key: the same element where it was`, !reread?.isError && second.length === 0 && changed?.id === placed?.id && changed.text === longer && changed.x === placed.x && changed.y === placed.y && changed.height > placed.height, JSON.stringify([textOf(reread), changed]).slice(0, 400));
    const refusals = [await mermaidOp({ text: 'flowchart LR\n  a --> b\n  a ->> c' }), await mermaidOp({ text: 'gantt\n  title x' }), await mermaidOp({ text: flow, layout: 'TB' }), await mermaidOp({ key: 'plan', text: flow, release: true })];
    check(`${label}: a line that cannot be read, a kind not drawn, a field it does not take and release with a text are refused with why, nothing made`, refusals.every((r) => r?.isError === true) && (await mermaidEls()).length === 1
      && ['mermaid: line 3, column 5: ', 'mermaid: gantt is not drawn yet (', 'mermaid: layout: not a field', 'mermaid: release goes with key alone'].every((w, i) => textOf(refusals[i]).includes(w)), JSON.stringify(refusals.map(textOf)).slice(0, 600));
    // As it is copied from a document, with a theme this server has not read yet, and words in a colour that could not be seen.
    const fenced = await s.call('apply_ops', { file: 'fenced.konai', ops: [{ op: 'mermaid', text: "\n```mermaid\n%%{init: {'theme':'neutral'}}%%\nflowchart LR\n  a --> b\n  style a fill:#ff0,color:#ff3\n```" }] });
    check(`${label}: a text between \`\`\` lines with a theme is drawn; words of it in a colour that cannot be seen are one warning`, !fenced?.isError && ((w) => w.length === 1 && w[0].startsWith('mermaid: words in a colour of the text that cannot be seen ') && w[0].endsWith(': #ffff33'))(JSON.parse(textOf(fenced)).warnings), textOf(fenced));
    const picture = async () => (await s.call('render', { file: 'mermaid.konai' }, 60000))?.content ?? [];
    const flowSvg = async (name) => [await s.call('export', { file: 'mermaid.konai', path: name }, 60000), existsSync(join(work, name)) ? readFileSync(join(work, name), 'utf8') : ''];
    const drawnPicture = await picture(), [drawnExport, drawnSvg] = await flowSvg('mermaid.svg');
    check(`${label}: a Mermaid diagram is drawn by render and export, with no warning`, drawnPicture.length === 1 && Buffer.from(drawnPicture[0].data ?? '', 'base64').length > 5000 && ['User', 'API', 'Cache'].every((w) => drawnSvg.includes(`>${w}<`)) && !textOf(drawnExport).includes('"warnings"'), `${drawnPicture.length} ${textOf(drawnExport)}`.slice(0, 300));
    // Released: boxes and lines by the text's ids, which the next call names; undone, the diagram is back.
    const styled = await s.call('apply_ops', { file: 'styled.konai', ops: [{ op: 'mermaid', key: 'plan', text: flow }, { op: 'theme', name: 'pop', restyle: true }, { op: 'update', id: 'plan', set: { style: { strokeColor: '#1971c2', backgroundColor: '#a5d8ff', fillStyle: 'hachure', strokeWidth: 3 } } }] });
    const [look] = JSON.parse(readFileSync(join(work, 'styled.konai'), 'utf8')).elements, unfit = await s.call('apply_ops', { file: 'styled.konai', ops: [{ op: 'update', id: 'plan', set: { strokeStyle: 'dashed' } }] });
    check(`${label}: a Mermaid diagram takes a theme laid on again and update's style over it; the way its lines are dashed is the text's`, !styled?.isError && look.backgroundColor === '#a5d8ff' && look.fillStyle === 'hachure' && look.strokeWidth === 3 && look.strokeColor === '#1971c2' && !!look.look?.frame && !look.look.box?.backgroundColor && unfit?.isError === true, JSON.stringify([textOf(styled), look, textOf(unfit)]).slice(0, 700));
    const before = readFileSync(join(work, 'mermaid.konai'), 'utf8');
    const released = await mermaidOp({ key: 'plan', release: true }), pieces = await mermaidEls();
    const goesOn = await s.call('apply_ops', { file: 'mermaid.konai', ops: [{ op: 'diagram', nodes: [{ key: 'log', label: 'Log' }], edges: [{ from: 'api', to: 'log' }] }, { op: 'update', key: 'db', set: { text: 'All orders' } }] });
    const wider = await mermaidEls();
    for (let i = 0; i < 2; i++) await s.call('undo', { file: 'mermaid.konai' });
    check(`${label}: a Mermaid diagram released is boxes and lines called by its ids, changed by a later diagram and update; undo brings it back`, !released?.isError && JSON.parse(textOf(released)).warnings.length === 0
      && pieces.map((e) => e.key).sort().join() === 'api,api>cache,api>db,cache,db,user,user>api' && ['api', 'user>api'].every((k) => JSON.parse(textOf(released)).refs[k]) && !goesOn?.isError && wider.length === 9 && wider.some((e) => e.key === 'api>log')
      && JSON.stringify(JSON.parse(readFileSync(join(work, 'mermaid.konai'), 'utf8')).elements) === JSON.stringify(JSON.parse(before).elements), JSON.stringify([textOf(released), pieces.map((e) => e.key), textOf(goesOn)]).slice(0, 900));
    // Made half as big, then released: as big as it was seen.
    const halved = await s.call('apply_ops', { file: 'half.konai', ops: [{ op: 'mermaid', key: 'plan', text: flow }] }), placedFull = JSON.parse(readFileSync(join(work, 'half.konai'), 'utf8')).elements[0];
    const half = await s.call('apply_ops', { file: 'half.konai', ops: [{ op: 'update', id: 'plan', set: { width: placedFull.width / 2, height: placedFull.height / 2 } }, { op: 'mermaid', key: 'plan', release: true }] }), api = JSON.parse(readFileSync(join(work, 'half.konai'), 'utf8')).elements.find((e) => e.key === 'api'), usual = pieces.find((e) => e.key === 'api');
    check(`${label}: a Mermaid diagram made half as big is released half as big: box, words, line`, !halved?.isError && !half?.isError && Math.abs(api.width - usual.width / 2) < 0.1 && api.labelSize === 10 && api.strokeWidth === placedFull.strokeWidth / 2, JSON.stringify([textOf(half), api, usual, placedFull]).slice(0, 700));
    const stateText = 'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy : go';
    const stated = await s.call('apply_ops', { file: 'released.konai', ops: [{ op: 'mermaid', key: 'st', text: stateText }, { op: 'create', element: { type: 'rectangle', key: 'box', x: -400, y: 0 } }, { op: 'connect', key: 'tie', from: 'box', to: 'st' }, { op: 'mermaid', key: 'st', release: true }] });
    check(`${label}: a state diagram released: its line keeps its ends' names; a line from outside is named in the warnings`, !stated?.isError && ['Idle', 'Busy', 'Idle>Busy'].every((k) => JSON.parse(textOf(stated)).refs[k])
      && ((w) => w.length > 0 && w[0].startsWith('mermaid: released: lines tied to the diagram'))(JSON.parse(textOf(stated)).warnings), textOf(stated).slice(0, 600));
    // A text spoiled in the file: a frame stands in the picture, and each answer says so.
    writeFileSync(join(work, 'mermaid.konai'), readFileSync(join(work, 'mermaid.konai'), 'utf8').replace('user([User]) -->', 'user([User]) ->>'));
    const spoiled = [await s.call('describe', { file: 'mermaid.konai' }), { content: (await picture()).filter((c) => c.type === 'text') }, (await flowSvg('spoiled.svg'))[0]];
    check(`${label}: a Mermaid diagram that cannot be drawn is in the warnings of describe, render and export, with its line`, spoiled.every((r) => { const w = JSON.parse(textOf(r) || '{}').warnings; return w?.length === 1 && w[0].startsWith('mermaid not drawn: plan: line 2, '); }), JSON.stringify(spoiled.map(textOf)).slice(0, 900));
    // A wiring sketch: parts with ports, wires from port to port, grounds on one shared rail.
    const wired = await s.call('apply_ops', { file: 'wiring.konai', ops: [
      { op: 'create', ref: 'mcu', element: { type: 'rectangle', key: 'mcu', x: 0, y: 0, labels: { top: 'MCU' }, ports: { right: ['GPIO4', 'GND'] } } },
      { op: 'create', ref: 'sensor', element: { type: 'rectangle', key: 'sensor', x: 400, y: 0, labels: { top: 'Sensor' }, ports: { left: ['DATA', 'GND'] } } },
      { op: 'connect', from: 'mcu.GPIO4', to: 'sensor.DATA', kind: 'line' },
      { op: 'create', element: { type: 'line', key: 'gnd', points: [[150, 300], [600, 300]] } },
      { op: 'connect', from: 'mcu', fromPort: 'GND', to: 'gnd', kind: 'line', route: 'elbow' },
      { op: 'connect', from: 'sensor', fromPort: 'GND', to: 'gnd', kind: 'line', toAt: 0.9 },
    ] });
    const wiredData = wired && !wired.isError ? JSON.parse(wired.content[0].text) : null;
    const wiredScene = await s.call('describe', { file: 'wiring.konai' });
    const wires = wiredScene && !wiredScene.isError ? JSON.parse(wiredScene.content[0].text).elements : [];
    const rail = wires.find((e) => e.key === 'gnd');
    check(`${label}: ports and a shared rail: wires from port to port and onto the rail, with no warnings; describe shows them`, !!wiredData && wiredData.warnings.length === 0 && !wiredData.hints
      && JSON.stringify(wires.find((e) => e.key === 'mcu')?.ports) === '{"right":["GPIO4","GND"]}' && wires.some((e) => e.fromPort === 'GPIO4' && e.toPort === 'DATA') && wires.filter((e) => e.to === rail?.id).length === 2 && wires.some((e) => e.toAt === 0.9), JSON.stringify(wired).slice(0, 400));
    // Rails drawn as bars: a wire tied to a bar drops straight onto it; a dot on a bar is a joint; a name too big for a bar is said with how to mend it.
    const barred = await s.call('apply_ops', { file: 'bars.konai', ops: [
      { op: 'create', element: { type: 'rectangle', key: 't', x: 100, y: 0, labels: { top: 'Temp' }, ports: { bottom: ['VCC', 'GND'] } } },
      { op: 'create', element: { type: 'rectangle', key: 'h', x: 500, y: 0, labels: { top: 'Humid' }, ports: { bottom: ['VCC', 'GND'] } } },
      { op: 'create', element: { type: 'rectangle', key: 'v33', x: 0, y: 300, width: 900, height: 10 } },
      { op: 'create', element: { type: 'rectangle', key: 'gnd', x: 0, y: 360, width: 900, height: 10 } },
      { op: 'connect', key: 'w1', from: 't.VCC', to: 'v33', kind: 'line' }, { op: 'connect', key: 'w2', from: 'h.VCC', to: 'v33', kind: 'line' },
      { op: 'create', element: { type: 'ellipse', key: 'j1', x: 700, y: 357, width: 12, height: 12 } }, { op: 'create', element: { type: 'ellipse', key: 'j2', x: 800, y: 357, width: 12, height: 12 } },
      { op: 'connect', key: 'w3', from: 't.GND', to: 'j1', kind: 'line', route: 'elbow' }, { op: 'connect', key: 'w4', from: 'h.GND', to: 'j2', kind: 'line', route: 'elbow' },
    ] });
    const barredData = barred && !barred.isError ? JSON.parse(barred.content[0].text) : null;
    const barScene = await s.call('describe', { file: 'bars.konai' });
    const barEls = barScene && !barScene.isError ? JSON.parse(barScene.content[0].text).elements : [];
    const drop = barEls.find((e) => e.key === 'w1');
    check(`${label}: rails drawn as bars: a wire drops straight onto a bar, a dot on a bar is a joint — no warnings`, !!barredData && barredData.warnings.length === 0 && drop?.toSide === 'top' && typeof drop?.toAt === 'number', JSON.stringify(barred).slice(0, 400));
    const named = await s.call('apply_ops', { file: 'bars.konai', ops: [{ op: 'update', id: 'v33', set: { labels: { left: '3V3 の共通の線' }, height: 8 } }] });
    const namedData = named && !named.isError ? JSON.parse(named.content[0].text) : null;
    const mend = /(\{"op".*\})$/.exec(namedData?.warnings?.[0] ?? '')?.[1];
    const mended = mend ? await s.call('apply_ops', { file: 'bars.konai', ops: [JSON.parse(mend)] }) : null;
    check(`${label}: a name too big for a bar is said with the operation that takes it off, and that operation clears it`, !!mend && !!mended && !mended.isError && JSON.parse(mended.content[0].text).warnings.length === 0, JSON.stringify(named).slice(0, 400));
    // Faults: warnings say what to mend, hints what may be better mended; describe says both for the whole drawing.
    const faulty = await s.call('apply_ops', { file: 'faulty.konai', ops: [
      ...['a', 'b', 'c', 'd'].map((k, i) => ({ op: 'create', ref: k, element: { type: 'rectangle', key: k, x: (i % 2) * 400, y: Math.floor(i / 2) * 300, width: 120, height: 60, labels: { center: k } } })),
      { op: 'connect', from: 'a', to: 'd' }, { op: 'connect', from: 'b', to: 'c' },
      { op: 'create', element: { type: 'line', key: 'drawn', points: [[60, 62], [60, 298]] } },
      { op: 'create', element: { type: 'text', x: 200, y: 500, text: 'fine print', fontSize: 8 } },
    ] });
    const faultyData = faulty && !faulty.isError ? JSON.parse(faulty.content[0].text) : null;
    const faultyScene = await s.call('describe', { file: 'faulty.konai' });
    const whole = faultyScene && !faultyScene.isError ? JSON.parse(faultyScene.content[0].text) : null;
    const drawnLine = whole?.elements.find((e) => e.key === 'drawn');
    check(`${label}: warnings (a text too small, with what to do) and hints (lines that cross) come apart, from apply_ops and from describe; a line made by its points is tied where its ends lie`, !!faultyData && faultyData.warnings.length === 1 && faultyData.warnings[0].startsWith('text too small:') && faultyData.warnings[0].includes('fontSize')
      && faultyData.hints?.length === 1 && faultyData.hints[0].startsWith('lines cross:') && whole?.warnings?.length === 1 && whole?.hints?.length === 1 && !!drawnLine?.from && !!drawnLine?.to && drawnLine.fromSide === 'bottom', JSON.stringify([faultyData, whole?.warnings, whole?.hints, drawnLine]).slice(0, 500));
    // The corner's radius: in a style, kept in the file, said by describe.
    const cornersMade = await s.call('apply_ops', { file: 'corners.konai', ops: [
      { op: 'diagram', nodes: [{ key: 'soft', label: 'Soft', style: { cornerRadius: 24 } }, { key: 'sharp', label: 'Sharp', style: { cornerRadius: 0 } }, { key: 'usual', label: 'Usual' }], groups: [{ key: 'frame', members: ['soft', 'sharp'], style: { rounded: 40 } }] },
    ] });
    const cornerScene = await s.call('describe', { file: 'corners.konai' });
    const cornerEls = cornerScene && !cornerScene.isError ? JSON.parse(cornerScene.content[0].text).elements : [];
    const radiusOf = (k) => cornerEls.find((e) => e.key === k)?.cornerRadius;
    const tooRound = await s.call('apply_ops', { file: 'corners.konai', ops: [{ op: 'update', id: 'soft', set: { cornerRadius: 999 } }] });
    check(`${label}: a corner's radius is written in a style, kept and described; one out of range is refused with the range`, !!cornersMade && !cornersMade.isError && radiusOf('soft') === 24 && radiusOf('sharp') === undefined && radiusOf('usual') === undefined && radiusOf('frame') === 40
      && tooRound?.isError === true && /0 to 200/.test(tooRound.content[0].text), JSON.stringify([cornersMade, tooRound]).slice(0, 400));
    // Pencil fills: the fill, its density, the preset that colours an area in behind things, the 色鉛筆 theme.
    const pencilMade = await s.call('apply_ops', { file: 'pencil.konai', ops: [
      { op: 'diagram', theme: '色鉛筆', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', style: { backgroundColor: 'green', fillStyle: 'hachure', fillDensity: 4 } }, { key: 'c', label: 'C' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] },
      { op: 'create', element: { type: 'rectangle', key: 'mark', contains: ['a', 'b'], style: { preset: 'pencil', color: 'yellow' } } },
    ] });
    const pencilData = pencilMade && !pencilMade.isError ? JSON.parse(pencilMade.content[0].text) : null;
    const pencilScene = await s.call('describe', { file: 'pencil.konai' });
    const pencilAll = pencilScene && !pencilScene.isError ? JSON.parse(pencilScene.content[0].text) : null;
    const pen = (k) => pencilAll?.elements.find((e) => e.key === k);
    const badFill = await s.call('apply_ops', { file: 'pencil.konai', ops: [{ op: 'update', id: 'a', set: { fillStyle: 'crayon' } }] });
    check(`${label}: pencil fills — the 色鉛筆 theme, a density, the preset pencil behind what it marks with no warning; describe says the fill; an unknown fill is refused with the ones there are`,
      pencilData?.theme === 'pencil' && pencilData.warnings.length === 0 && pen('a')?.fillStyle === 'pencil' && pen('a')?.cornerRadius === 16 && pen('b')?.fillStyle === 'hachure' && pen('b')?.fillDensity === 4
      && pen('mark')?.strokeColor === 'transparent' && pen('mark')?.fillStyle === 'pencil' && pencilAll.elements.indexOf(pen('mark')) < pencilAll.elements.indexOf(pen('a')) && !pencilAll.warnings
      && badFill?.isError === true && /solid, hachure, cross-hatch, pencil/.test(badFill.content[0].text), JSON.stringify([pencilData, badFill]).slice(0, 500));
    // The paper's colour and a fill's direction.
    const papered = await s.call('apply_ops', { file: 'paper.konai', ops: [{ op: 'paper', color: 'cream' }, { op: 'create', element: { type: 'rectangle', key: 'a', x: 0, y: 0, style: { backgroundColor: 'green', fillStyle: 'hachure', fillAngle: 45 } } }] });
    const paperData = papered && !papered.isError ? JSON.parse(papered.content[0].text) : null;
    const paperScene = await s.call('describe', { file: 'paper.konai' });
    const paperAll = paperScene && !paperScene.isError ? JSON.parse(paperScene.content[0].text) : null;
    const badPaper = await s.call('apply_ops', { file: 'paper.konai', ops: [{ op: 'paper', color: 'sand' }] });
    check(`${label}: the paper operation sets the drawing's paper, kept and described; a fill's direction is kept; an unknown paper is refused`, paperData?.paper === '#fbf6e9' && paperAll?.paper === '#fbf6e9' && paperAll.elements[0].fillAngle === 45
      && badPaper?.isError === true && /white, cream, gray, blue or #rrggbb/.test(badPaper.content[0].text), JSON.stringify([paperData, badPaper]).slice(0, 400));
    // The diagram kinds: a sequence diagram and an ER diagram in one operation each; describe says the kinds; given again, only what differs changes.
    const seqOp = { op: 'sequence', actors: [{ key: 'user', label: 'User', shape: 'person' }, { key: 'api', label: 'API' }, { key: 'db', label: 'DB', shape: 'cylinder' }],
      messages: [{ from: 'user', to: 'api', label: 'log in' }, { from: 'api', to: 'db', label: 'find user' }, { from: 'db', to: 'api', label: 'user', kind: 'reply' }, { from: 'api', to: 'user', label: 'token', kind: 'reply', key: 'token' }] };
    const seqMade = await s.call('apply_ops', { file: 'seq.konai', ops: [seqOp] });
    const seqData = seqMade && !seqMade.isError ? JSON.parse(seqMade.content[0].text) : null;
    const seqMore = await s.call('apply_ops', { file: 'seq.konai', ops: [{ ...seqOp, messages: [...seqOp.messages.slice(0, 1), { from: 'api', to: 'api', label: 'check', key: 'check' }, ...seqOp.messages.slice(1)] }] });
    const seqScene = await s.call('describe', { file: 'seq.konai' });
    const seqAll = seqScene && !seqScene.isError ? JSON.parse(seqScene.content[0].text) : null;
    const seqKey = (k) => seqAll?.elements.find((e) => e.key === k);
    const noActor = await s.call('apply_ops', { file: 'seq.konai', ops: [{ op: 'sequence', actors: [{ key: 'a' }], messages: [{ from: 'a', to: 'b' }] }] });
    check(`${label}: a sequence diagram in one operation, with no warning; given again with a message more, the same elements stay; describe says the kind; an unknown actor is refused with the actors`,
      seqData?.warnings.length === 0 && seqData.refs.user && seqData.refs.token && !!seqMore && !seqMore.isError && JSON.parse(seqMore.content[0].text).warnings.length === 0
      && JSON.stringify(seqAll?.kinds) === '[{"key":"sequence","kind":"sequence"}]' && seqKey('token')?.id === seqData.refs.token && !!seqKey('check') && seqKey('m2')?.label === 'find user' && seqKey('user.life')?.from === seqKey('user')?.id
      && noActor?.isError === true && /no actor b \(the actors: a\)/.test(noActor.content[0].text), JSON.stringify([seqData, seqAll?.kinds, noActor]).slice(0, 500));
    const erMade = await s.call('apply_ops', { file: 'er.konai', ops: [{ op: 'er', tables: [
      { key: 'customer', name: 'Customer', columns: [{ name: 'id', pk: true }, { name: 'name' }] },
      { key: 'order', name: 'Order', columns: [{ name: 'id', pk: true }, { name: 'customer_id', fk: 'customer.id' }, { name: 'date', type: 'date' }] }] }] });
    const erData = erMade && !erMade.isError ? JSON.parse(erMade.content[0].text) : null;
    const erScene = await s.call('describe', { file: 'er.konai' });
    const erAll = erScene && !erScene.isError ? JSON.parse(erScene.content[0].text) : null;
    const erKey = (k) => erAll?.elements.find((e) => e.key === k);
    check(`${label}: an ER diagram in one operation: tables with their columns, the relation an fk makes tied to both columns' rows, no warning`, erData?.warnings.length === 0 && erKey('order')?.type === 'table' && erKey('order')?.rows === 4 && erKey('order')?.columns === 2
      && erKey('order>customer')?.from === erKey('order')?.id && erKey('order>customer')?.to === erKey('customer')?.id && erKey('order>customer')?.fromRow === 2 && erKey('order>customer')?.toRow === 1 && erAll.kinds[0].kind === 'er', JSON.stringify([erData, erKey('order>customer')]).slice(0, 500));
    const laneMade = await s.call('apply_ops', { file: 'kinds2.konai', ops: [
      { op: 'swimlane', lanes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], steps: [{ key: 's1', lane: 'a', label: 'One' }, { key: 's2', lane: 'b', label: 'Two?', shape: 'diamond' }, { key: 's3', lane: 'a', label: 'Three' }], edges: [{ from: 's1', to: 's2' }, { from: 's2', to: 's3', label: 'yes' }] },
      { op: 'mindmap', root: { label: 'Root', children: [{ label: 'One', children: [{ label: 'Leaf' }] }, { label: 'Two' }] } }] });
    const laneData = laneMade && !laneMade.isError ? JSON.parse(laneMade.content[0].text) : null;
    const laneScene = await s.call('describe', { file: 'kinds2.konai' });
    const laneAll = laneScene && !laneScene.isError ? JSON.parse(laneScene.content[0].text) : null;
    check(`${label}: swimlanes and a mind map in one operation each, side by side, with no warning; describe says both kinds`, laneData?.warnings.length === 0 && JSON.stringify(laneAll?.kinds) === '[{"key":"swimlane","kind":"swimlane"},{"key":"mindmap","kind":"mindmap"}]'
      && laneAll.elements.find((e) => e.key === 's2')?.type === 'diamond' && !!laneAll.elements.find((e) => e.key === 'mindmap.1.1') && !laneAll.warnings, JSON.stringify([laneData, laneAll?.kinds]).slice(0, 400));
    const refused = await s.call('apply_ops', { file: '../outside.konai', ops: [] });
    check(`${label}: a file outside the working folder is refused`, refused?.isError === true, JSON.stringify(refused));
    const rendered = await s.call('render', { file: 'check.konai' }, 60000);
    const img = rendered?.content?.find((c) => c.type === 'image');
    const png = img ? Buffer.from(img.data, 'base64') : null;
    check(`${label}: render returns a PNG`, !!png && png.length > 1000 && png.subarray(1, 4).toString() === 'PNG', JSON.stringify(rendered).slice(0, 300));
    if (png && process.env.KONAI_SHOT) writeFileSync(process.env.KONAI_SHOT, png);
    // The Mermaid elements (one of each kind): the app started for the picture reads Mermaid before it draws them.
    copyFileSync(join(ROOT, 'tests', 'fixtures', 'mermaid-six.konai'), join(work, 'mermaid-six.konai'));
    const six = await s.call('export', { file: 'mermaid-six.konai', path: 'mermaid-six.svg' }, 60000);
    const sixSvg = existsSync(join(work, 'mermaid-six.svg')) ? readFileSync(join(work, 'mermaid-six.svg'), 'utf8') : '';
    const sixPng = (await s.call('render', { file: 'mermaid-six.konai' }, 60000))?.content?.find((c) => c.type === 'image');
    check(`${label}: a file of Mermaid elements is exported and rendered with all six drawn`, !six?.isError && ['Web', '翌日に発送', 'CUSTOMER', '聞き取り', '待機', '+count() : int'].every((w) => sixSvg.includes(`>${w}<`))
      && !sixSvg.includes('Mermaid 図を描けません') && !!sixPng && Buffer.from(sixPng.data, 'base64').length > 20000, JSON.stringify([six, sixSvg.length, sixPng?.data.length]).slice(0, 300));
    // A line is tied to one of them as to any shape, by its box.
    const [first] = JSON.parse(readFileSync(join(work, 'mermaid-six.konai'), 'utf8')).elements;
    const joined = await s.call('apply_ops', { file: 'mermaid-six.konai', ops: [{ op: 'create', element: { type: 'rectangle', key: 'box', x: first.x, y: first.y - 200 } }, { op: 'connect', key: 'tie', from: 'box', to: first.id }] });
    const tie = JSON.parse(readFileSync(join(work, 'mermaid-six.konai'), 'utf8')).elements.find((e) => e.key === 'tie');
    check(`${label}: connect ties a line to a Mermaid element`, !joined?.isError && tie?.endBinding?.elementId === first.id && Math.abs(tie.y + tie.points.at(-1)[1] - first.y) < 6, JSON.stringify([joined, tie]).slice(0, 400));
    // With showIds: the picture with a tag at every element, and the table of what to write for each tag.
    const plainParts = rendered?.content?.length;
    const tagged = await s.call('render', { file: 'diagram.konai', showIds: true }, 60000);
    const taggedImg = tagged?.content?.find((c) => c.type === 'image');
    const table = tagged?.content?.find((c) => c.type === 'text')?.text ?? '';
    const rows = table.split('\n').filter((r) => r.includes('\t')).map((r) => r.split('\t'));
    const taggedPng = taggedImg ? Buffer.from(taggedImg.data, 'base64') : null;
    check(`${label}: render with showIds returns the picture and the table of tags`, plainParts === 1 && !!taggedPng && taggedPng.subarray(1, 4).toString() === 'PNG' && rows[0]?.join() === 'tag,use,type,text,group' && rows.length === 12 && rows.some((r) => r[0] === 'cache' && r[1] === 'cache') && rows.some((r) => r[0] === 'api1>cache'), JSON.stringify(tagged).slice(0, 300));
    if (taggedPng && process.env.KONAI_IDS_SHOT) writeFileSync(process.env.KONAI_IDS_SHOT, taggedPng);
    // export: the finished picture written to a file inside the working folder; the answer is words, no image.
    const shots = process.env.KONAI_EXPORT_SHOTS;
    const pxSize = (b) => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) });
    const exScene = JSON.parse((await s.call('describe', { file: 'diagram.konai' })).content[0].text);
    const exported = await s.call('export', { file: 'diagram.konai', path: 'docs/images/diagram.png' }, 60000);
    const exInfo = exported && !exported.isError ? JSON.parse(exported.content[0].text) : null;
    const exFile = join(work, 'docs', 'images', 'diagram.png');
    const exBytes = existsSync(exFile) ? readFileSync(exFile) : null;
    check(`${label}: export writes the drawing as a PNG where it is told (folders made), at twice its size with room round it, and answers in words`,
      !!exInfo && exported.content.length === 1 && exInfo.path === 'docs/images/diagram.png' && !!exBytes && exBytes.subarray(1, 4).toString() === 'PNG' && pxSize(exBytes).width === exInfo.width && exInfo.bytes === exBytes.length && exInfo.scale === 2
      && Math.abs(exInfo.width - (exScene.bounds.width + 32) * 2) < 80 && exBytes.includes(Buffer.from('Software\0konai-draw', 'latin1')) && exBytes[25] === 6, JSON.stringify([exported, exScene.bounds]).slice(0, 400));
    if (exBytes && shots) writeFileSync(join(shots, `1-export-${label.includes('electron') ? 'electron' : 'node'}.png`), exBytes);
    const again = await s.call('export', { file: 'diagram.konai', path: 'docs/images/diagram.png', scale: 1, padding: 0, background: 'transparent' }, 60000);
    const info2 = again && !again.isError ? JSON.parse(again.content[0].text) : null;
    const bytes2 = existsSync(exFile) ? readFileSync(exFile) : null;
    // The first pixel of a picture with no ground is clear: the first scanline's first pixel is four zero bytes.
    const idat = bytes2 ? (() => { const parts = []; let at = 8; while (at < bytes2.length) { const n = bytes2.readUInt32BE(at); if (bytes2.subarray(at + 4, at + 8).toString() === 'IDAT') parts.push(bytes2.subarray(at + 8, at + 8 + n)); at += 12 + n; } return inflateSync(Buffer.concat(parts)); })() : null;
    check(`${label}: exported again it replaces its own picture; scale 1 with no room and no ground is the drawing's own size, its corner clear`,
      info2?.replaced === true && info2.scale === 1 && info2.width < exInfo.width / 1.9 && !!idat && idat[1] === 0 && idat[2] === 0 && idat[3] === 0 && idat[4] === 0, JSON.stringify(again).slice(0, 300));
    if (bytes2 && shots) writeFileSync(join(shots, `1-export-transparent-${label.includes('electron') ? 'electron' : 'node'}.png`), bytes2);
    // A part: the frame named and what it holds; the picture carries that part's drawing (compressed, in an iTXt chunk).
    const partMade = await s.call('export', { file: 'diagram.konai', path: 'docs/images/app.png', only: ['app'], embed: true }, 60000);
    const partInfo = partMade && !partMade.isError ? JSON.parse(partMade.content[0].text) : null;
    const partBytes = existsSync(join(work, 'docs', 'images', 'app.png')) ? readFileSync(join(work, 'docs', 'images', 'app.png')) : null;
    const carriedAt = partBytes ? partBytes.indexOf(Buffer.from('iTXtkonai-draw\0\x01\0\0\0', 'latin1')) : -1;
    const carriedKeys = carriedAt > 0 ? JSON.parse(inflateSync(partBytes.subarray(carriedAt + 19, carriedAt + 4 + partBytes.readUInt32BE(carriedAt - 4))).toString('utf8')).elements.map((e) => e.key).filter(Boolean).sort().join() : '';
    const noPart = await s.call('export', { file: 'diagram.konai', path: 'docs/images/none.png', only: ['nothing'] }, 60000);
    const bare = await s.call('export', { file: 'diagram.konai', path: 'docs/images/bare.png' }, 60000);
    const partAt = join(work, 'docs', 'images', 'app.png');
    const unsaid = await s.call('export', { file: 'diagram.konai', path: 'docs/images/app.png' }, 60000);
    const kept = existsSync(partAt) && !!partBytes && readFileSync(partAt).equals(partBytes);
    const given = await s.call('export', { file: 'diagram.konai', path: 'docs/images/app.png', embed: false }, 60000);
    check(`${label}: a PNG that carries its drawing is not written over until embed is said; embed:false writes the picture alone and says the drawing is gone`,
      unsaid?.isError === true && /carries its editable drawing.*embed:true.*embed:false/.test(unsaid.content[0].text) && kept
      && !given?.isError && JSON.parse(given.content[0].text).carriesDrawing === false && /is gone: tell the user/.test(given.content[0].text) && !readFileSync(partAt).includes(Buffer.from('iTXt')), JSON.stringify([unsaid, kept, given]).slice(0, 700));
    check(`${label}: export of a part — the frame named with what it holds — is smaller, and carries that part's drawing; a name that is none's is refused; with embed left out nothing is carried, and the answer says so`,
      !!partInfo && partInfo.width < exInfo.width && partInfo.carriesDrawing === true && carriedKeys === 'api1,api2,app' && noPart?.isError === true && /no element nothing/.test(noPart.content[0].text)
      && !bare?.isError && JSON.parse(bare.content[0].text).carriesDrawing === false && !readFileSync(join(work, 'docs', 'images', 'bare.png')).includes(Buffer.from('iTXt')), JSON.stringify([partMade, carriedKeys, noPart, bare]).slice(0, 500));
    if (partBytes && shots) writeFileSync(join(shots, `2-export-part-${label.includes('electron') ? 'electron' : 'node'}.png`), partBytes);
    // The same drawing as an SVG: the path's ending says so. Lines are paths, words are texts held to their widths.
    const svgMade = await s.call('export', { file: 'diagram.konai', path: 'docs/images/diagram.svg' }, 60000);
    const svgInfo = svgMade && !svgMade.isError ? JSON.parse(svgMade.content[0].text) : null;
    const svgFile = join(work, 'docs', 'images', 'diagram.svg');
    const svgText = existsSync(svgFile) ? readFileSync(svgFile, 'utf8') : '';
    const svgAgain = await s.call('export', { file: 'diagram.konai', path: 'docs/images/diagram.svg', only: ['app'] }, 60000);
    writeFileSync(join(work, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const svgOver = await s.call('export', { file: 'diagram.konai', path: 'logo.svg' }, 60000);
    check(`${label}: export to a .svg writes an SVG of the drawing's own size — paths and texts, konai-draw's mark — replaces its own, and not another's`,
      !!svgInfo && svgInfo.format === 'svg' && svgInfo.scale === undefined && Math.abs(svgInfo.width - (exScene.bounds.width + 32)) < 40 && svgInfo.bytes === Buffer.byteLength(svgText)
      && svgText.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') && svgText.includes('<!-- konai-draw export -->') && (svgText.match(/<path /g) ?? []).length > 10
      && /<text [^>]*textLength="[\d.]+"[^>]*>[^<]+<\/text>/.test(svgText) && svgText.trimEnd().endsWith('</svg>')
      && !svgAgain?.isError && JSON.parse(svgAgain.content[0].text).replaced === true && JSON.parse(svgAgain.content[0].text).width < svgInfo.width
      && svgOver?.isError === true && /did not export it.*logo-diagram\.svg/.test(svgOver.content[0].text), JSON.stringify([svgMade, svgAgain, svgOver, svgText.slice(0, 300)]).slice(0, 700));
    if (svgText && shots) writeFileSync(join(shots, `3-export-${label.includes('electron') ? 'electron' : 'node'}.svg`), svgText);
    writeFileSync(join(work, 'photo.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
    const over = await s.call('export', { file: 'diagram.konai', path: 'photo.png' }, 60000);
    const out = await s.call('export', { file: 'diagram.konai', path: '../out.png' }, 60000);
    const none = await s.call('export', { file: 'nothing-here.konai', path: 'x.png' }, 60000);
    check(`${label}: export does not write over a file that is not its own, outside the working folder, or an empty drawing — and says what to do`,
      over?.isError === true && /did not export it.*photo-diagram\.png/.test(over.content[0].text) && out?.isError === true && /outside the working folder/.test(out.content[0].text)
      && none?.isError === true && /draw it first/.test(none.content[0].text) && !existsSync(join(work, '..', 'out.png')), JSON.stringify([over, out, none]).slice(0, 400));
  } finally {
    await s.close();
    cleared(work);
  }
}

/** With settings: the user's file and the working folder's over it — themes, the defaults, the picture's size, the words added. */
async function runSettings(label, cmd, args) {
  const work = mkdtempSync(join(tmpdir(), 'konai-mcp-check-'));
  const userData = join(work, '.userdata');
  mkdirSync(userData);
  // A 2×1 PNG (signature and header: enough for the size and a data URL).
  const PNG = Buffer.from('89504e470d0a1a0a0000000d494844520000000200000001080600000000000000', 'hex');
  const main = join(work, '.lib-main'), team = join(work, '.lib-team');
  mkdirSync(main); mkdirSync(join(team, 'net'), { recursive: true });
  writeFileSync(join(main, 'db.png'), PNG);
  writeFileSync(join(main, 'konai-library.json'), JSON.stringify({ items: { 'db.png': { tags: ['database', 'データベース'] } } }));
  writeFileSync(join(team, 'net', 'router.png'), PNG);
  writeFileSync(join(team, 'net', 'konai-library.json'), JSON.stringify({ items: { 'router.png': { tags: ['router', 'ルーター'], favorite: true } } }));
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ type: 'konai-draw-settings', defaults: { theme: 'mono', direction: 'LR' }, mcp: { renderMaxSide: 500, instructions: 'Labels in English.' },
    libraries: [{ id: 'main', name: '手元', path: main }, { id: 'team', name: 'チーム', path: team }],
    themes: [{ id: 'team', name: 'チーム', description: 'our colours', roles: { box: { strokeColor: '#112233', backgroundColor: '#ddeeff', fillStyle: 'solid' } } }] }));
  writeFileSync(join(work, 'konai-draw.settings.json'), JSON.stringify({ mcp: { instructions: 'Titles on every frame.' } }));
  // A template in the working folder's own folder: a drawing that says what it is and which of its words are to be written over.
  mkdirSync(join(work, 'konai-draw.templates'));
  writeFileSync(join(work, 'konai-draw.templates', 'one-box.konai'), JSON.stringify({ type: 'konai-draw', version: 2,
    elements: [{ id: 'tplbox0000000001', type: 'rectangle', x: 0, y: 0, width: 200, height: 80, key: 'box', labels: { center: '名前' } }],
    template: { name: '箱ひとつ', description: 'one box, to try templates with', tags: ['箱'], slots: [{ key: 'box', hint: 'the name in the box' }] } }));
  const s = session(cmd, args, work, { KONAI_USER_DATA: userData });
  const json = (r) => (r && !r.isError ? JSON.parse(r.content[0].text) : null);
  try {
    const init = await s.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-check', version: '1' } });
    const said = init.result?.instructions ?? '';
    s.notify('notifications/initialized', {});
    // The names in the instructions; how to use them, and what else there is, in the guide.
    const guide = (await s.call('guide', {}))?.content[0].text ?? '';
    check(`${label}: the instructions name the themes (built in and the user's), the default and both files' own words; the guide has the fonts and how a theme is named`,
      said.length <= 3800 && ['standard (標準)', 'pop (ポップ)', 'pencil (色鉛筆)', 'team (チーム)', 'new drawings: mono', 'direction LR', 'Titles on every frame.', 'Labels in English.'].every((t) => said.includes(t))
      && ['- standard (標準)', '- pop (ポップ)', '- pencil (色鉛筆)', '- team (チーム): our colours', 'a new drawing is in mono', 'runs LR', 'klee-one (', 'Titles on every frame.', 'Labels in English.'].every((t) => guide.includes(t)), said.slice(-900));
    const at = (scene, key) => scene?.elements.find((e) => e.key === key);
    check(`${label}: the instructions name the templates there are; the guide says how to place one, with its slots`, /template \{id, fill\?\}/.test(said) && said.includes('one-box (箱ひとつ): one box, to try templates with')
      && guide.includes('{op:"template", id, fill?') && guide.includes('- one-box (箱ひとつ): one box, to try templates with — slots: box'), said.slice(-600));
    const templates = json(await s.call('list_templates', { query: '箱' }));
    const placed = json(await s.call('apply_ops', { file: 'tpl.konai', ops: [{ op: 'template', id: '箱ひとつ', fill: { box: '受付' } }, { op: 'template', id: 'one-box', prefix: 'b' }] }));
    const tplScene = json(await s.call('describe', { file: 'tpl.konai' }));
    const noSlot = await s.call('apply_ops', { file: 'tpl2.konai', ops: [{ op: 'template', id: 'one-box', fill: { other: 'x' } }] });
    check(`${label}: list_templates gives a template with its slots; the template operation places it with the slots written over, and again under a prefix; a slot that is none is refused with the ones there are`,
      templates?.templates?.[0]?.id === 'one-box' && templates.templates[0].slots?.[0]?.now === '名前' && placed?.warnings?.length === 0 && at(tplScene, 'box')?.labels?.center === '受付'
      && at(tplScene, 'b.box')?.labels?.center === '名前' && at(tplScene, 'b.box')?.x > at(tplScene, 'box')?.x && noSlot?.isError === true && /no slot other; its slots: box/.test(noSlot.content?.[0]?.text ?? ''), JSON.stringify([templates, placed, tplScene, noSlot]).slice(0, 700));
    // Live sync: the app's line of the state file says the drawing is open and what is selected; what a person
    // changed in the file since this server wrote it is said by describe and with the next change.
    const liveMade = json(await s.call('apply_ops', { file: 'live.konai', ops: [{ op: 'diagram', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }], edges: [{ from: 'web', to: 'api' }] }] }));
    writeFileSync(join(userData, 'live.json'), JSON.stringify({ version: 1, drawings: [{ file: join(work, 'live.konai'), revision: liveMade?.revision, selected: ['api'], dirty: false, at: Date.now() }] }));
    const liveSeen = json(await s.call('describe', { file: 'live.konai' }));
    const liveDoc = JSON.parse(readFileSync(join(work, 'live.konai'), 'utf8'));
    liveDoc.elements.find((e) => e.key === 'web').labels.center = '画面';
    writeFileSync(join(work, 'live.konai'), JSON.stringify(liveDoc));
    const liveChanged = json(await s.call('describe', { file: 'live.konai' }));
    const liveNext = json(await s.call('apply_ops', { file: 'live.konai', ops: [{ op: 'update', id: 'api', set: { label: 'Gateway' } }] }));
    const agentNoted = JSON.parse(readFileSync(join(userData, 'live-agent.json'), 'utf8')).writes.some((w) => w.file === realpathSync.native(join(work, 'live.konai')) && w.revision === liveNext?.revision);
    check(`${label}: describe says the drawing is open in konai-draw and what is selected there; what the person changed since is said by describe and with the next change; the server notes what it wrote`,
      liveSeen?.open === true && JSON.stringify(liveSeen.selected) === '["api"]' && liveSeen.userChanges === undefined && JSON.stringify(liveChanged?.userChanges) === '{"added":[],"changed":["web"],"removed":[]}'
      && /the user changed the drawing since your last change — changed: web/.test(liveNext?.notes?.[0] ?? '') && agentNoted, JSON.stringify([liveSeen?.open, liveSeen?.selected, liveChanged?.userChanges, liveNext?.notes]).slice(0, 400));
    const two = { op: 'diagram', nodes: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B', style: 'accent' }], edges: [{ from: 'a', to: 'b' }] };
    const usual = json(await s.call('apply_ops', { file: 'usual.konai', ops: [two] }));
    const usualScene = json(await s.call('describe', { file: 'usual.konai' }));
    check(`${label}: a new drawing takes the default theme and direction; style "accent" is the theme's stress`, !!usual && usualScene?.theme === 'mono'
      && at(usualScene, 'a')?.backgroundColor === '#ffffff' && at(usualScene, 'b')?.backgroundColor === '#9ca3af' && at(usualScene, 'b')?.x > at(usualScene, 'a')?.x && at(usualScene, 'b')?.y === at(usualScene, 'a')?.y, JSON.stringify(usualScene).slice(0, 400));
    const named = json(await s.call('apply_ops', { file: 'named.konai', ops: [{ ...two, theme: 'チーム' }] }));
    const later = json(await s.call('apply_ops', { file: 'named.konai', ops: [{ op: 'create', element: { type: 'rectangle', key: 'c', x: 0, y: 300, labels: { center: 'C' } } }] }));
    const namedScene = json(await s.call('describe', { file: 'named.konai' }));
    check(`${label}: a theme named (the user's, by its name) is kept with the file and laid on what a later call makes`, named?.theme === 'team' && !!later && namedScene?.theme === 'team' && at(namedScene, 'c')?.strokeColor === '#112233' && at(namedScene, 'c')?.backgroundColor === '#ddeeff', JSON.stringify([named, namedScene]).slice(0, 400));
    const again = json(await s.call('apply_ops', { file: 'named.konai', ops: [{ op: 'theme', name: 'pop', restyle: true }] }));
    const popScene = json(await s.call('describe', { file: 'named.konai' }));
    const none = await s.call('apply_ops', { file: 'named.konai', ops: [{ op: 'theme', name: 'neon' }] });
    check(`${label}: a theme laid on what is there; an unknown theme is refused with the ones there are`, again?.theme === 'pop' && ['a', 'c'].every((k) => at(popScene, k)?.backgroundColor === '#b3e3fc') && none?.isError === true && /no theme neon.*standard \(標準\).*team \(チーム\)/.test(none.content[0].text), JSON.stringify([again, none]).slice(0, 400));
    // Two libraries (the user's, listed in the settings): icons of both, the tags and libraries with an empty query, an icon by its tag.
    const listed = json(await s.call('list_icons', { query: '' }));
    check(`${label}: list_icons looks in every library, the starred first, and with nothing asked lists the tags and the libraries`, listed?.icons.map((i) => i.id).join() === 'team:net/router.png,db.png'
      && listed.icons[0].library === 'チーム' && listed.icons[0].favorite === true && listed.tags.join() === 'database,router,データベース,ルーター' && JSON.stringify(listed.libraries) === JSON.stringify([{ id: 'main', name: '手元', icons: 1 }, { id: 'team', name: 'チーム', icons: 1 }]), JSON.stringify(listed));
    const one = json(await s.call('list_icons', { query: 'ルーター', library: 'team' }));
    const byTag = json(await s.call('apply_ops', { file: 'icons.konai', ops: [{ op: 'diagram', nodes: [{ key: 'r', label: 'Router', icon: 'team:net/router.png' }, { key: 'd', label: 'DB', icon: 'データベース' }] }] }));
    const iconScene = json(await s.call('describe', { file: 'icons.konai' }));
    check(`${label}: an icon is placed by its id in another library, or by a tag that says which`, one?.icons.length === 1 && one.tags === undefined && byTag?.icons?.['データベース'] === 'db.png' && iconScene?.elements.filter((e) => e.type === 'image').length === 2, JSON.stringify([one, byTag]).slice(0, 400));
    const rendered = await s.call('render', { file: 'named.konai' }, 60000);
    const img = rendered?.content?.find((c) => c.type === 'image');
    const png = img ? Buffer.from(img.data, 'base64') : null;
    const side = png ? Math.max(png.readUInt32BE(16), png.readUInt32BE(20)) : 0;
    check(`${label}: render keeps to the settings' size`, side > 0 && side <= 500, `long side ${side}`);
  } finally {
    await s.close();
    cleared(work);
  }
}

// ---- two windows of the app, a drawing in each, and the server beside them ----
// The real app (headless, a throwaway data folder; scripts/open/main.cjs drives it) with a.konai and b.konai open,
// each in its window. The server is told of each drawing what is selected in its own window, and what it changes
// in one file shows in that file's window — and in no other.
async function runWindows(electron) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const work = mkdtempSync(join(tmpdir(), 'konai-mcp-windows-'));
  const json = (r) => (r && !r.isError ? JSON.parse(r.content[0].text) : null);
  const profile = join(work, '.profile'), control = join(work, '.control');
  mkdirSync(profile); mkdirSync(control);
  const s = session(process.execPath, [join(ROOT, 'out', 'mcp.cjs')], work, { KONAI_USER_DATA: profile });
  let app = null;
  try {
    await s.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-check', version: '1' } });
    const madeA = json(await s.call('apply_ops', { file: 'a.konai', ops: [{ op: 'diagram', nodes: [{ key: 'web', label: 'Web' }, { key: 'api', label: 'API' }], edges: [{ from: 'web', to: 'api' }] }] }));
    const madeB = json(await s.call('apply_ops', { file: 'b.konai', ops: [{ op: 'diagram', nodes: [{ key: 'db', label: 'DB' }, { key: 'cache', label: 'Cache' }], edges: [{ from: 'db', to: 'cache' }] }] }));
    const A = realpathSync.native(join(work, 'a.konai')), B = realpathSync.native(join(work, 'b.konai'));
    app = spawn(electron, ['--ozone-platform=headless', '--ozone-override-screen-size=1920,1200', join(ROOT, 'scripts', 'open', 'main.cjs'), A, B], { cwd: ROOT, env: { ...process.env, KONAI_PROFILE: profile, KONAI_APP_DATA: profile, KONAI_OPEN_CONTROL: control }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', n = 0;
    app.stdout.on('data', (d) => { out += d; });
    app.stderr.on('data', () => undefined);
    const gone = new Promise((done) => app.on('exit', done));
    /** Asked of the app (see scripts/open/main.cjs): its answer, or { error } when none comes in 30 s. */
    const ask = async (cmd, more = {}) => {
      n++;
      writeFileSync(join(control, `ask-${n}.json.tmp`), JSON.stringify({ cmd, ...more }));
      renameSync(join(control, `ask-${n}.json.tmp`), join(control, `ask-${n}.json`));
      for (const end = Date.now() + 30000; Date.now() < end;) {
        if (existsSync(join(control, `answer-${n}.json`))) return JSON.parse(readFileSync(join(control, `answer-${n}.json`), 'utf8'));
        await sleep(50);
      }
      return { error: `no answer to ${cmd}` };
    };
    /** Window `w`'s state once `is` holds of it (or as it is when `ms` are over). */
    const until = async (is, w, ms = 20000) => {
      let t = await ask('state', { w });
      for (const end = Date.now() + ms; !is(t) && Date.now() < end;) { await sleep(150); t = await ask('state', { w }); }
      return t;
    };
    for (const end = Date.now() + 90000; !out.includes('READY') && app.exitCode === null && Date.now() < end;) await sleep(100);
    const same = (x, y) => !!x && realpathSync.native(x) === y;
    let a = await until((t) => same(t.file, A), 0), b = await until((t) => same(t.file, B), 1);
    check('two windows: konai-draw a.konai b.konai — each drawing in a window of its own', !!madeA && !!madeB && same(a.file, A) && same(b.file, B) && b.windows === 2 && a.texts === 'API,Web' && b.texts === 'Cache,DB', JSON.stringify([a, b]).slice(0, 500));
    // Something else is selected in each window.
    await ask('select', { key: 'web', w: 0 });
    await ask('select', { key: 'cache', w: 1 });
    const lines = () => { try { return JSON.parse(readFileSync(join(profile, 'live.json'), 'utf8')).drawings; } catch { return []; } };
    const lineOf = (file) => lines().find((l) => same(l.file, file));
    for (const end = Date.now() + 15000; !(lineOf(A)?.selected.join() === 'web' && lineOf(B)?.selected.join() === 'cache') && Date.now() < end;) await sleep(100);
    check('two windows: the state file has a line for each window, with what is selected there', lines().length === 2 && lineOf(A)?.selected.join() === 'web' && lineOf(B)?.selected.join() === 'cache', JSON.stringify(lines()));
    const seenA = json(await s.call('describe', { file: 'a.konai' })), seenB = json(await s.call('describe', { file: 'b.konai' }));
    check('two windows: describe says of each drawing that it is open, and what is selected in its own window', seenA?.open === true && seenB?.open === true && JSON.stringify(seenA.selected) === '["web"]' && JSON.stringify(seenB.selected) === '["cache"]', JSON.stringify([seenA?.open, seenA?.selected, seenB?.open, seenB?.selected]));
    // The server changes b.konai: it shows in the second window, and the first is left as it is — nothing said there.
    const changedB = json(await s.call('apply_ops', { file: 'b.konai', ops: [{ op: 'update', id: 'cache', set: { label: 'Redis' } }] }));
    b = await until((t) => t.texts === 'DB,Redis', 1);
    await sleep(700);
    a = await ask('state', { w: 0 });
    check('two windows: a change to b.konai shows in the second window only — the first has its drawing as it was, and is told nothing', !!changedB && b.texts === 'DB,Redis' && a.texts === 'API,Web' && a.toast === '' && a.bar === '' && a.dirty === false && a.problems.length === 0 && b.problems.length === 0, JSON.stringify([a, b]).slice(0, 700));
    const changedA = json(await s.call('apply_ops', { file: 'a.konai', ops: [{ op: 'update', id: 'web', set: { label: '画面' } }] }));
    a = await until((t) => t.texts === 'API,画面', 0);
    b = await ask('state', { w: 1 });
    check('two windows: and a change to a.konai in the first only', !!changedA && a.texts === 'API,画面' && b.texts === 'DB,Redis', JSON.stringify([a.texts, b.texts]));
    // The second window is closed: its line is gone, the first's stays.
    await ask('close', { w: 1 });
    for (const end = Date.now() + 15000; !(lines().length === 1 && lineOf(A)) && Date.now() < end;) await sleep(100);
    const afterB = json(await s.call('describe', { file: 'b.konai' }));
    check('two windows: the second window closed — its line is gone and describe says b.konai is open no more; a.konai still is', lines().length === 1 && !!lineOf(A) && afterB?.open !== true && json(await s.call('describe', { file: 'a.konai' }))?.open === true, JSON.stringify([lines(), afterB?.open]));
    await ask('end');
    const ended = await Promise.race([gone, sleep(30000).then(() => 'late')]);
    check('two windows: the app ends', ended !== 'late', String(ended));
  } finally {
    if (app && app.exitCode === null && app.signalCode === null) app.kill('SIGKILL');
    await s.close();
    cleared(work);
  }
}

const electron = createRequire(import.meta.url)('electron');
await run('node out/mcp.cjs', process.execPath, [join(ROOT, 'out', 'mcp.cjs')]);
await run('electron --mcp', electron, [ROOT, '--mcp']);
// As Codex and Claude Desktop start it: with a few variables only, so with no display (Linux). Render starts the app again.
if (process.platform === 'linux') {
  const work = mkdtempSync(join(tmpdir(), 'konai-mcp-check-'));
  const s = session('/usr/bin/env', ['-i', `HOME=${work}`, `PATH=${process.env.PATH}`, `KONAI_USER_DATA=${join(work, '.userdata')}`, electron, ROOT, '--mcp'], work, {});
  try {
    const init = await s.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-check', version: '1' } }, 20000);
    s.notify('notifications/initialized', {});
    if (init.result) await s.call('apply_ops', { file: 'd.konai', ops: [{ op: 'create', element: { type: 'rectangle', x: 0, y: 0 } }] }, 20000);
    const shot = init.result ? await s.call('render', { file: 'd.konai' }) : null;
    check('electron --mcp with no display: it answers, and renders', init.result?.serverInfo?.name === 'konai-draw' && shot?.content?.[0]?.type === 'image', JSON.stringify([init.error ?? '', shot ?? '']).slice(0, 300) + s.stderr().slice(0, 300));
  } finally {
    await s.close();
    cleared(work);
  }
}
await runSettings('settings', process.execPath, [join(ROOT, 'out', 'mcp.cjs')]);
await runWindows(electron);
process.exit(failures.length ? 1 : 0);

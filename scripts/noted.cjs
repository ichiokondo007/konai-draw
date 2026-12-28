// For the checks that drive the real app: what the app keeps of its drawings by itself, read from outside — the
// works in its data folder (src/main/works.ts: works/<id>/drawing.konai, meta.json, images/).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
/** A file's content by a short name (as the app's revisionOfText). */
const revisionOf = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);

/** The works in the data folder `data` that have a drawing, the one written last first: { id, dir, text, at, meta } — `meta`: null when there is none that speaks of this drawing. */
function works(data) {
  const root = path.join(data, 'works');
  let names = [];
  try { names = fs.readdirSync(root); } catch { return []; }
  const all = [];
  for (const id of names.filter((name) => ID.test(name))) {
    const dir = path.join(root, id), text = read(path.join(dir, 'drawing.konai'));
    if (text === null) continue;
    let meta = null;
    try { meta = JSON.parse(read(path.join(dir, 'meta.json'))); } catch { meta = null; }
    if (!meta || meta.id !== id || meta.drawing !== revisionOf(text)) meta = null;
    let at = 0;
    try { at = fs.statSync(path.join(dir, 'drawing.konai')).mtimeMs; } catch { /* gone meanwhile */ }
    all.push({ id, dir, text, at, meta });
  }
  return all.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}

/** The work written last (the drawing that is open, while an app runs), or null. */
const latest = (data) => works(data)[0] ?? null;

/** The file the work written last notes — { file, dirty, revision } — or null: no work, or its drawing has no file. */
function noted(data) {
  const meta = latest(data)?.meta;
  return meta && meta.file ? { file: meta.file.path, dirty: meta.dirty, revision: meta.file.revision } : null;
}

/** Everything under works/ — every name, every file's content: the same text as long as nothing there was written, made or taken away. */
function snapshot(data) {
  const out = [];
  const walk = (dir) => {
    let names = [];
    try { names = fs.readdirSync(dir).sort(); } catch { return; }
    for (const name of names) {
      const full = path.join(dir, name);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      if (st.isDirectory()) { out.push(`${full}/`); walk(full); } else out.push(`${full} ${crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')}`);
    }
  };
  walk(path.join(data, 'works'));
  return out.join('\n');
}

/** The old autosave's three (konai-draw up to 0.9.6), names, contents and times: the app must leave them as they are. */
function oldSnapshot(data) {
  const out = [];
  for (const name of ['autosave.konai', 'autosave-file.json']) {
    const file = path.join(data, name);
    if (fs.existsSync(file)) out.push(`${name} ${fs.statSync(file).mtimeMs} ${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`);
  }
  const images = path.join(data, 'autosave-images');
  if (fs.existsSync(images)) for (const name of fs.readdirSync(images).sort()) out.push(`autosave-images/${name} ${fs.statSync(path.join(images, name)).mtimeMs} ${crypto.createHash('sha256').update(fs.readFileSync(path.join(images, name))).digest('hex')}`);
  return out.join('\n');
}

module.exports = { works, latest, noted, snapshot, oldSnapshot, revisionOf };

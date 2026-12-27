// Waits of the smoke steps: for a state, not for a time. A fixed wait is too short on a busy machine (the check
// after it fails though the app is right) and too long on every other. These look until what is waited for is
// there, and give up at a bound, saying what they waited for.
//   until(what, cond)        waits for cond; its value. At the bound: a FAIL line naming `what`, and the last value.
//   soon(name, cond, detail) a check of what comes a moment after something was done: ok as soon as it holds.
//   menu(name)               a menu command sent to the page, and waited for until it has run to its end (a command
//                            may ask the main process for a dialog or a file, and goes on when the answer is back).
//   frames()                 waits until the page has drawn (two frames of its own): what a change shows is there.
//   pageWait(ms)             a wait the page itself keeps: its own timers due before then have run when it ends.
//   allSeen()                waits until the page has seen let go every key and button sent to it so far.
//   pointerAt(x, y)          waits until the page has been told the pointer is at (x, y), after a move sent to it.
//   picture()                a picture of the window that shows what the page has drawn by now.
//   pageCpu()                the processor time the page's process has used, in ms (NaN where the system does not tell).
//   heldUp()                 how many times slower than a quiet machine the page is just now, the machine being busy.
// cond: page code (a string, run in the page) or a function (may be async). A check of something that must NOT
// happen cannot be waited for this way: there a fixed wait stays, with the reason written beside it.
module.exports = ({ js, check, wc, app }) => {
  const BOUND = 10000;
  // The waits in here are by their own timer: the steps' `sleep` itself waits for the page to have seen the input sent (allSeen below).
  const tick = (ms) => new Promise((r) => setTimeout(r, ms));
  const look = (cond) => (typeof cond === 'string' ? js(cond) : cond());
  // A wait that took over a second is said in the log (an `ok` line: it is no failure): within its bound a wait
  // passes however long it took, and an app grown slow at something would otherwise show nowhere.
  const SLOW = 1000;
  const slow = (from, what) => { const took = Date.now() - from; if (took > SLOW) console.log(`ok   (slow: waited ${took} ms for: ${what})`); };
  const wait = async (cond, ms, what) => {
    let value, error;
    for (const from = Date.now(), end = from + ms; ;) {
      try { value = await look(cond); error = undefined; } catch (err) { value = undefined; error = err; }
      if (value || Date.now() >= end) { if (value) slow(from, what); return { value, error }; }
      await tick(15);
    }
  };
  const until = async (what, cond, ms = BOUND) => {
    const { value, error } = await wait(cond, ms, what);
    if (!value) check(`waited for: ${what}`, false, `not there within ${ms} ms${error ? ` (${error.message})` : ''}`);
    return value;
  };
  const soon = async (name, cond, detail = '', ms = BOUND) => {
    const { value, error } = await wait(cond, ms, name);
    const told = typeof detail === 'function' ? await Promise.resolve().then(detail).catch((err) => String(err)) : detail;
    check(name, !!value, value ? told : [told, `not within ${ms} ms`, error ? error.message : ''].filter(Boolean).join(' — '));
    return !!value;
  };
  const menu = async (name) => {
    const before = await js(`window.__konaiDebug.menuDone()`);
    wc.send('menu', name);
    await until(`the menu command ${name} to run to its end`, `window.__konaiDebug.menuDone() > ${before}`);
  };
  /**
   * Waits until the page has drawn: a change is drawn in the frame after it, and what is shown is looked at only
   * then. Two frames of the page's own — on a busy machine they come late, and a wait of so many milliseconds
   * kept here ended before them.
   */
  const frames = () => js(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))`);

  /**
   * A wait the page itself keeps, for what the page does a moment later by a timer of its own (a pane that follows
   * the text half a second after the last letter). Its timers due before then have run when this ends, however
   * long the machine kept the page waiting: a wait kept here could end before the page had got to them.
   */
  const pageWait = (ms) => js(`new Promise((ok) => setTimeout(() => ok(true), ${ms}))`);

  // ---- keys and the pointer ----
  // What the page was told of the keys and the pointer, kept by the page itself (from the first use on): how many
  // keys and buttons it saw let go, and where it was last told the pointer is.
  const inputSeen = () => js(`(window.__smokeInput ??= (() => { const seen = { keyup: 0, pointerup: 0, at: null }; window.addEventListener('keyup', () => { seen.keyup++; }, true); window.addEventListener('pointerup', () => { seen.pointerup++; }, true); window.addEventListener('pointermove', (e) => { seen.at = [e.clientX, e.clientY]; }, true); return seen; })())`);
  /**
   * Waits until the page has seen let go every key and button sent to it so far (main.cjs counts the ones sent):
   * their handlers have run by then. What it does not see within two seconds fails the test (a key or a button
   * that never reaches the page is a fault of the app or of the test, whatever the checks after it say); it is
   * then counted as seen, so that the step goes on and each one lost is told once.
   */
  const allSeen = async () => {
    const sent = wc.smokeSent;
    if (!sent || wc.isDestroyed()) return;
    sent.offset ??= { keyup: 0, pointerup: 0 };
    for (const from = Date.now(); ; await tick(2)) {
      // (A page that is gone or going — the window closing at the end of a step — has nothing more to see.)
      const seen = await inputSeen().catch(() => null);
      if (!seen) return;
      const missing = { keyup: sent.keyup - sent.offset.keyup - seen.keyup, pointerup: sent.pointerup - sent.offset.pointerup - seen.pointerup };
      if (missing.keyup <= 0 && missing.pointerup <= 0) { slow(from, 'the page to see the keys and buttons sent to it'); return; }
      if (Date.now() - from > 2000) {
        check('the page sees every key and button sent to it', false, `not seen by the page within 2 s: ${missing.keyup > 0 ? `${missing.keyup} key(s) let go ` : ''}${missing.pointerup > 0 ? `${missing.pointerup} button(s) let go` : ''}`);
        sent.offset = { keyup: sent.keyup - seen.keyup, pointerup: sent.pointerup - seen.pointerup };
        return;
      }
    }
  };
  /**
   * Waits until the page has been told the pointer is at (x, y) (the coordinates a move was sent with: the page's
   * own times its zoom). For the moves of a drag: sent at a fixed pace they are folded into one on a busy machine.
   */
  const pointerAt = async (x, y, what = 'a move') => {
    const [rx, ry] = [Math.round(x), Math.round(y)], zoom = wc.getZoomFactor();
    for (const from = Date.now(); ; await tick(2)) {
      const at = (await inputSeen()).at;
      if (at && Math.abs(at[0] * zoom - rx) <= 1 && Math.abs(at[1] * zoom - ry) <= 1) { slow(from, `the page to be told of the pointer at ${rx},${ry} (${what})`); return; }
      if (Date.now() - from > 5000) throw new Error(`the page was not told of the pointer at ${rx},${ry} within 5 s (${what}; last told ${JSON.stringify(at)}, zoom ${zoom})`);
    }
  };

  /**
   * A picture of the window with what the page has drawn by now. A change is drawn in the frame after it, and the
   * window shows a frame a moment after the page drew it: a picture taken a fixed time after a change was, on a
   * busy machine, of the frame before. So two frames are waited for in the page, and the picture is taken again
   * until two in a row are the same (for at most three seconds: something that keeps moving gives the last).
   */
  const picture = async () => {
    await frames();
    let img = await wc.capturePage(), bits = img.toBitmap();
    for (const end = Date.now() + 3000; Date.now() < end;) {
      await tick(30);
      const next = await wc.capturePage(), nextBits = next.toBitmap();
      if (nextBits.equals(bits)) return next;
      [img, bits] = [next, nextBits];
    }
    return img;
  };

  // ---- how long something takes ----
  // A limit on a time is there to find the app grown slow. Measured by the clock on the wall, it also finds the
  // machine busy with something else (the page kept waiting for a processor), and fails though nothing is slower.
  // Two ways round that, both leaving the limit as it is on a quiet machine:
  //   pageCpu: the processor time the page's process used over a piece of work (the waiting is not in it);
  //   heldUp:  work of a known length done in the page now — how much longer it takes than on the quiet machine
  //            the limits were written on is how slow the page is just now, and a limit is given that many times
  //            over. The app grown slow is still found: the work here is not the app's, and does not grow with it.
  const pageCpu = () => {
    const m = app.getAppMetrics().find((p) => p.pid === wc.getOSProcessId());
    return typeof m?.cpu?.cumulativeCPUUsage === 'number' ? m.cpu.cumulativeCPUUsage * 1000 : NaN;
  };
  // 16 million bytes read and written: some 100 ms of the processor on the machines this runs on, and never under
  // 15 (so a system that tells less than that for it does not tell the page's processor time: nothing is made of it).
  const BYTES = `(() => { const t = performance.now(); const a = new Uint8Array(4e6); let x = 0; for (let k = 0; k < 4; k++) for (let i = 0; i < a.length; i++) { a[i] = (a[i] + i) & 255; x += a[i]; } return performance.now() - t + (x < 0 ? 1 : 0); })()`;
  /** Whether the system tells the page's processor time (looked at with the work above). */
  const cpuTold = async () => { const from = pageCpu(); await js(BYTES); return pageCpu() - from >= 15; };
  // Work like the app's own (a list of 75,000 things made, written out, read back and sorted; 8 million bytes
  // read and written), as long as what the limits are on. On the quiet machine the limits were written on it
  // takes 100 to 125 ms in the app's page (77 to 98 ms in an empty one), and with six busy loops on its four
  // processors 135 to 790 ms.
  const WORK = `(() => { const t = performance.now(); const list = []; for (let i = 0; i < 75000; i++) list.push({ id: 'e' + i, x: (i * 37) % 1000, y: (i * 91) % 700, label: 'box ' + i, points: [[0, 0], [i % 50, i % 30]] }); const again = JSON.parse(JSON.stringify(list)); again.sort((a, b) => a.x - b.x || a.y - b.y); const a = new Uint8Array(8e6); let x = 0; for (let i = 0; i < a.length; i++) { a[i] = (a[i] + i) & 255; x += a[i]; } return performance.now() - t + (x < 0 || again.length < 0 ? 1 : 0); })()`;
  const WORK_MS = 120;
  /**
   * How many times slower than the quiet machine the limits were written on the page is just now: the time the
   * work above takes (done twice, the quicker: one held up by chance is not the machine) over the 120 ms it is
   * given there. Never under 1: on a quiet machine, and on a quicker one, the limits stay as written. On a busy
   * machine it is the waiting for a processor and the processor shared with others; on a slower machine, the
   * machine. (With five runs of this test at once and three busy loops on four processors it was 8 to 15, and
   * what the limits are on took 8 to 9 times as long: a busy machine's limits are wider than they need be.)
   */
  const heldUp = async () => Math.max(1, Math.min(await js(WORK), await js(WORK)) / WORK_MS);
  return { until, soon, menu, frames, pageWait, inputSeen, allSeen, pointerAt, picture, pageCpu, heldUp, cpuTold };
};

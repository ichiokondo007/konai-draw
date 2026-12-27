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
//   heldUp()                 how many times longer than its own work the page takes just now, the machine being busy.
// cond: page code (a string, run in the page) or a function (may be async). A check of something that must NOT
// happen cannot be waited for this way: there a fixed wait stays, with the reason written beside it.
module.exports = ({ js, check, wc, app }) => {
  const BOUND = 10000;
  // The waits in here are by their own timer: the steps' `sleep` itself waits for the page to have seen the input sent (allSeen below).
  const tick = (ms) => new Promise((r) => setTimeout(r, ms));
  const look = (cond) => (typeof cond === 'string' ? js(cond) : cond());
  const wait = async (cond, ms) => {
    let value, error;
    for (const end = Date.now() + ms; ;) {
      try { value = await look(cond); error = undefined; } catch (err) { value = undefined; error = err; }
      if (value || Date.now() >= end) return { value, error };
      await tick(15);
    }
  };
  const until = async (what, cond, ms = BOUND) => {
    const { value, error } = await wait(cond, ms);
    if (!value) check(`waited for: ${what}`, false, `not there within ${ms} ms${error ? ` (${error.message})` : ''}`);
    return value;
  };
  const soon = async (name, cond, detail = '', ms = BOUND) => {
    const { value, error } = await wait(cond, ms);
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
   * their handlers have run by then. What it does not see within two seconds is said in the log, counted as
   * seen, and the step goes on as it did before these waits: the checks after it tell whether that mattered.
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
      if (missing.keyup <= 0 && missing.pointerup <= 0) return;
      if (Date.now() - from > 2000) {
        console.log(`ok   (not seen by the page within 2 s: ${missing.keyup > 0 ? `${missing.keyup} key(s) let go ` : ''}${missing.pointerup > 0 ? `${missing.pointerup} button(s) let go` : ''})`);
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
      if (at && Math.abs(at[0] * zoom - rx) <= 1 && Math.abs(at[1] * zoom - ry) <= 1) return;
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
  //   heldUp:  work of a known length done in the page now — how much longer it takes than it needs is how much
  //            the machine holds the page up, and a limit on the clock is given that many times over.
  const pageCpu = () => {
    const m = app.getAppMetrics().find((p) => p.pid === wc.getOSProcessId());
    return typeof m?.cpu?.cumulativeCPUUsage === 'number' ? m.cpu.cumulativeCPUUsage * 1000 : NaN;
  };
  // 16 million bytes read and written: some 100 ms of the processor on the machines this runs on, and never under
  // 15 (so a system that tells less than that for it does not tell the page's processor time: nothing is made of it).
  const WORK = `(() => { const t = performance.now(); const a = new Uint8Array(4e6); let x = 0; for (let k = 0; k < 4; k++) for (let i = 0; i < a.length; i++) { a[i] = (a[i] + i) & 255; x += a[i]; } return performance.now() - t + (x < 0 ? 1 : 0); })()`;
  const work = async () => { const from = pageCpu(); const passed = await js(WORK); return { passed, cpu: pageCpu() - from }; };
  /** Whether the system tells the page's processor time (looked at with the work above). */
  const cpuTold = async () => (await work()).cpu >= 15;
  /**
   * How many times longer than its own work the page takes just now: the time the work above took by the clock
   * over the processor time it used. 1 on a quiet machine (and where the processor time is not told: the limits
   * then stay as written); 3 when the page waits for a processor two thirds of the time. The processor time is
   * counted in steps of 10 to 16 ms, so the work is done twice and the two are added.
   */
  const heldUp = async () => {
    const [a, b] = [await work(), await work()];
    const passed = a.passed + b.passed, cpu = a.cpu + b.cpu;
    return cpu >= 30 ? Math.max(1, passed / cpu) : 1;
  };
  return { until, soon, menu, frames, pageWait, inputSeen, allSeen, pointerAt, picture, pageCpu, heldUp, cpuTold };
};

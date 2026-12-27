// Waits of the smoke steps: for a state, not for a time. A fixed wait is too short on a busy machine (the check
// after it fails though the app is right) and too long on every other. These look until what is waited for is
// there, and give up at a bound, saying what they waited for.
//   until(what, cond)        waits for cond; its value. At the bound: a FAIL line naming `what`, and the last value.
//   soon(name, cond, detail) a check of what comes a moment after something was done: ok as soon as it holds.
//   menu(name)               a menu command sent to the page, and waited for until it has run to its end (a command
//                            may ask the main process for a dialog or a file, and goes on when the answer is back).
//   picture()                a picture of the window that shows what the page has drawn by now.
//   pageCpu()                the processor time the page's process has used, in ms (NaN where the system does not tell).
//   heldUp()                 how many times longer than its own work the page takes just now, the machine being busy.
// cond: page code (a string, run in the page) or a function (may be async). A check of something that must NOT
// happen cannot be waited for this way: there a fixed wait stays, with the reason written beside it.
module.exports = ({ js, sleep, check, wc, app }) => {
  const BOUND = 10000;
  const look = (cond) => (typeof cond === 'string' ? js(cond) : cond());
  const wait = async (cond, ms) => {
    let value, error;
    for (const end = Date.now() + ms; ;) {
      try { value = await look(cond); error = undefined; } catch (err) { value = undefined; error = err; }
      if (value || Date.now() >= end) return { value, error };
      await sleep(15);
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
   * A picture of the window with what the page has drawn by now. A change is drawn in the frame after it, and the
   * window shows a frame a moment after the page drew it: a picture taken a fixed time after a change was, on a
   * busy machine, of the frame before. So two frames are waited for in the page, and the picture is taken again
   * until two in a row are the same (for at most three seconds: something that keeps moving gives the last).
   */
  const picture = async () => {
    await js(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))`);
    let img = await wc.capturePage(), bits = img.toBitmap();
    for (const end = Date.now() + 3000; Date.now() < end;) {
      await sleep(30);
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
  return { until, soon, menu, picture, pageCpu, heldUp, cpuTold };
};

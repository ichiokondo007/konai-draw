// How long a piece of work takes, for the tests that guard against work that grows too fast (a list looked
// through for every element): the processor time this process used for it, not the time on the clock — a test
// that waits its turn beside others (every test file runs at once, and other things run on the machine) has not
// become slower. Work that takes longer than its limit is done again, twice at most: the best time counts.
import assert from 'node:assert/strict';

/** The processor time `work` takes (ms): the shortest of up to three goes, the later ones only when one was over `limit`. */
export function cpuMs(work: () => void, limit: number, usedMs: () => number = processorMs): number {
  let best = Infinity;
  for (let go = 0; go < 3 && best >= limit; go++) {
    const from = usedMs();
    work();
    best = Math.min(best, usedMs() - from);
  }
  return best;
}
/** The processor time this process has used so far (ms). (Its steps are coarse on Windows — about 16 ms: the limits are far above that.) */
const processorMs = (): number => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

/** `work` takes less than `limit` ms of processor time (see cpuMs). */
export function quick(work: () => void, limit: number, usedMs?: () => number): void {
  const ms = cpuMs(work, limit, usedMs);
  assert.ok(ms < limit, `${Math.round(ms)} ms of processor time (the limit: ${limit})`);
}

// How long a piece of work takes, for the tests that guard against work that grows too fast (a list looked
// through for every element): the processor time this process used for it, not the time on the clock — a test
// that waits its turn beside others (every test file runs at once, and other things run on the machine) has not
// become slower. Work that takes longer than its limit is done again, twice at most: the best time counts.
import assert from 'node:assert/strict';

/** The processor time `work` takes (ms): the shortest of up to three goes, the later ones only when one was over `limit`. */
export function cpuMs(work: () => void, limit: number): number {
  let best = Infinity;
  for (let go = 0; go < 3 && best >= limit; go++) {
    const from = process.cpuUsage();
    work();
    const used = process.cpuUsage(from);
    best = Math.min(best, (used.user + used.system) / 1000);
  }
  return best;
}

/** `work` takes less than `limit` ms of processor time (see cpuMs). */
export function quick(work: () => void, limit: number): void {
  const ms = cpuMs(work, limit);
  assert.ok(ms < limit, `${Math.round(ms)} ms of processor time (the limit: ${limit})`);
}

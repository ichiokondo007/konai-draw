// One konai-draw over a data folder, for tests/instance.test.ts: it waits for the moment given (so that several
// started together ask at once), claims the folder, says "first" or "second", and stays until its input ends
// (or it is killed, as an app that crashes: its mark is then left behind).
import { claimInstance } from '../../src/main/instance.ts';

const [userData, at] = process.argv.slice(2);
if (!userData) throw new Error('give the data folder');
while (Date.now() < Number(at ?? 0)) { /* spun, not slept: all of them go on within the same moment */ }
const claim = claimInstance(userData);
process.stdout.write(`${(await claim.first) ? 'first' : 'second'}\n`);
process.stdin.resume();
process.stdin.on('end', () => { claim.release(); process.exit(0); });

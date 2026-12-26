import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD, NO_BUILD, buildLabel, buildReport, buildVersion, commitMark, readBuildInfo } from '../src/core/buildInfo.ts';
import { buildSource, collectBuildInfo, commitExpected } from '../scripts/buildInfo.ts';
import type { BuildSource } from '../scripts/buildInfo.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NOW = new Date('2026-12-27T03:14:15.678Z');
/** A build source with package.json 0.9.3 and no git; `over` changes parts of it. */
const source = (over: Partial<BuildSource> = {}): BuildSource => ({
  root: '/repo',
  env: {},
  now: NOW,
  git: () => null,
  read: (file) => (file === join('/repo', 'package.json') ? '{"version":"0.9.3"}' : null),
  ...over,
});
/** A git that answers `rev-parse` with `head` and `status` with `status`. */
const git = (head: string, status = '', cdup = '\n') => (args: readonly string[]): string | null => (args.includes('--show-cdup') ? cdup : args[0] === 'rev-parse' ? head : args[0] === 'status' ? status : null);

test('the build is shown as version (commit, day)', () => {
  const info = { version: '0.9.3', commit: 'a3b2a9b', dirty: false, builtAt: '2026-12-27T03:14:15Z' };
  assert.equal(buildLabel(info, true), '0.9.3 (a3b2a9b, 2026-12-27)');
  assert.match(buildLabel(info), /^0\.9\.3 \(a3b2a9b, 2026-12-2[678]\)$/); // the day on this machine's clock
  assert.equal(buildReport(info), 'konai-draw 0.9.3 (a3b2a9b, 2026-12-27T03:14:15Z)');
  assert.equal(buildVersion(info), '0.9.3+a3b2a9b');
});

test('a build with changes in no commit is marked', () => {
  const info = { version: '0.9.3', commit: 'a3b2a9b', dirty: true, builtAt: '2026-12-27T03:14:15Z' };
  assert.equal(commitMark(info), 'a3b2a9b-dirty');
  assert.equal(buildLabel(info, true), '0.9.3 (a3b2a9b-dirty, 2026-12-27)');
  assert.equal(buildReport(info), 'konai-draw 0.9.3 (a3b2a9b-dirty, 2026-12-27T03:14:15Z)');
  assert.equal(buildVersion(info), '0.9.3+a3b2a9b.dirty');
});

test('what is not known is left out, never made up', () => {
  const noCommit = { version: '0.9.3', commit: '', dirty: false, builtAt: '2026-12-27T03:14:15Z' };
  assert.equal(buildLabel(noCommit, true), '0.9.3 (2026-12-27)');
  assert.equal(buildReport(noCommit), 'konai-draw 0.9.3 (2026-12-27T03:14:15Z)');
  assert.equal(buildVersion(noCommit), '0.9.3');
  assert.equal(buildLabel(NO_BUILD), '0.0.0');
  assert.equal(buildReport(NO_BUILD), 'konai-draw 0.0.0');
  assert.equal(buildVersion(NO_BUILD), '0.0.0');
});

test('what the build wrote in is read with care', () => {
  assert.deepEqual(readBuildInfo(undefined), NO_BUILD);
  assert.deepEqual(readBuildInfo('0.9.3'), NO_BUILD);
  assert.deepEqual(readBuildInfo({ version: 3, commit: 'not a commit', dirty: 'yes', builtAt: 'today' }), NO_BUILD);
  // A long id is cut to seven; dirty counts only with a commit; a date that is no date is dropped.
  assert.deepEqual(readBuildInfo({ version: '1.0.0-beta.1', commit: 'a3b2a9b0123456789abcdef0123456789abcdef0', dirty: true, builtAt: '2026-12-27T03:14:15Z' }),
    { version: '1.0.0-beta.1', commit: 'a3b2a9b', dirty: true, builtAt: '2026-12-27T03:14:15Z' });
  assert.deepEqual(readBuildInfo({ version: '0.9.3', commit: '', dirty: true, builtAt: '2026-13-45T99:99:99Z' }), { version: '0.9.3', commit: '', dirty: false, builtAt: '' });
});

test('run without a build (as here), the code says so with the stand-in', () => {
  assert.deepEqual(BUILD, NO_BUILD);
});

test('the build takes the version from package.json, the commit from git and the time from the clock', () => {
  assert.deepEqual(collectBuildInfo(source({ git: git('a3b2a9b\n') })), { version: '0.9.3', commit: 'a3b2a9b', dirty: false, builtAt: '2026-12-27T03:14:15Z' });
});

test('changes in no commit mark the build', () => {
  assert.equal(collectBuildInfo(source({ git: git('a3b2a9b\n', ' M src/app.ts\n') })).dirty, true);
  assert.equal(collectBuildInfo(source({ git: git('a3b2a9b\n', '?? new.ts\n') })).dirty, true);
  // git answered for the commit but not for the changes: not marked.
  assert.equal(collectBuildInfo(source({ git: (args) => (args.includes('--show-cdup') ? '\n' : args[0] === 'rev-parse' ? 'a3b2a9b\n' : null) })).dirty, false);
});

test('sources unpacked inside another repository do not take that one\'s commit', () => {
  // git climbs to the repository above (--show-cdup says how far): its commit and its changes are not this build's.
  assert.deepEqual(collectBuildInfo(source({ git: git('bbbbbbb\n', ' M other.txt\n', '../\n') })), { version: '0.9.3', commit: '', dirty: false, builtAt: '2026-12-27T03:14:15Z' });
  assert.equal(collectBuildInfo(source({ git: git('bbbbbbb\n', '', '../../\n') })).commit, '');
});

test('a version with a suffix (0.9.4-beta.1, 1.0.0-rc.1) is said whole', () => {
  for (const version of ['0.9.4-beta.1', '1.0.0-rc.1']) {
    const info = collectBuildInfo(source({ git: git('a3b2a9b\n'), read: () => JSON.stringify({ version }) }));
    assert.equal(info.version, version);
    assert.equal(buildLabel(info, true), `${version} (a3b2a9b, 2026-12-27)`);
    assert.equal(buildReport(info), `konai-draw ${version} (a3b2a9b, 2026-12-27T03:14:15Z)`);
    assert.equal(buildVersion(info), `${version}+a3b2a9b`);
  }
});

test('a commit is expected on GitHub Actions and at the top of a repository, not elsewhere', () => {
  assert.equal(commitExpected(source()), false);
  assert.equal(commitExpected(source({ env: { GITHUB_SHA: '1111111111111111111111111111111111111111' } })), true);
  assert.equal(commitExpected(source({ read: (file) => (file === join('/repo', '.git', 'HEAD') ? 'ref: refs/heads/main\n' : null) })), true);
  // A worktree: .git is a file.
  assert.equal(commitExpected(source({ read: (file) => (file === join('/repo', '.git') ? 'gitdir: /elsewhere\n' : null) })), true);
});

test('with no git, or outside a repository, the build goes on without a commit', () => {
  assert.deepEqual(collectBuildInfo(source()), { version: '0.9.3', commit: '', dirty: false, builtAt: '2026-12-27T03:14:15Z' });
  assert.equal(collectBuildInfo(source({ git: git('fatal: not a git repository\n') })).commit, '');
  // No package.json either: the stand-in version, and still no error.
  assert.deepEqual(collectBuildInfo(source({ read: () => null })), { version: '0.0.0', commit: '', dirty: false, builtAt: '2026-12-27T03:14:15Z' });
  assert.equal(collectBuildInfo(source({ read: () => 'not json' })).version, '0.0.0');
});

test('a time given to the build (check-package, comparing with a package) is used; one of another form is not', () => {
  assert.equal(collectBuildInfo(source({ env: { KONAI_BUILT_AT: '2026-01-02T03:04:05Z' } })).builtAt, '2026-01-02T03:04:05Z');
  assert.equal(collectBuildInfo(source({ env: { KONAI_BUILT_AT: 'yesterday' } })).builtAt, '2026-12-27T03:14:15Z');
  assert.equal(collectBuildInfo(source({ env: { KONAI_BUILT_AT: '' } })).builtAt, '2026-12-27T03:14:15Z');
});

test('on GitHub Actions the commit is GITHUB_SHA, and git is not asked', () => {
  const asked: string[] = [];
  const info = collectBuildInfo(source({ env: { GITHUB_SHA: 'A3B2A9B0123456789abcdef0123456789abcdef0', GITHUB_EVENT_NAME: 'push' }, git: (args) => { asked.push(args.join(' ')); return ' M x\n'; } }));
  assert.deepEqual(info, { version: '0.9.3', commit: 'a3b2a9b', dirty: false, builtAt: '2026-12-27T03:14:15Z' });
  assert.deepEqual(asked, []);
});

test('for a pull request the commit is the branch\'s own, not the merge commit of the run', () => {
  const env = { GITHUB_SHA: '1111111111111111111111111111111111111111', GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: '/event.json' };
  const read = (event: string | null) => (file: string): string | null => (file === '/event.json' ? event : '{"version":"0.9.3"}');
  assert.equal(collectBuildInfo(source({ env, read: read('{"pull_request":{"head":{"sha":"2222222222222222222222222222222222222222"}}}') })).commit, '2222222');
  // An event file that cannot be read, or says nothing of the kind: GITHUB_SHA.
  assert.equal(collectBuildInfo(source({ env, read: read(null) })).commit, '1111111');
  assert.equal(collectBuildInfo(source({ env, read: read('{"pull_request":{}}') })).commit, '1111111');
  assert.equal(collectBuildInfo(source({ env, read: read('{') })).commit, '1111111');
});

test('the real source: this repository gives package.json\'s version; a folder that is no repository gives no commit', () => {
  const pkg: { version: string } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const here = collectBuildInfo({ ...buildSource(ROOT), env: {} });
  assert.equal(here.version, pkg.version);
  assert.match(here.commit, /^([0-9a-f]{7})?$/);
  assert.match(here.builtAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const bare = mkdtempSync(join(tmpdir(), 'konai-build-info-'));
  try {
    writeFileSync(join(bare, 'package.json'), '{"version":"0.9.3"}');
    // GIT_CEILING_DIRECTORIES: git does not look above the folder (the temporary folder may itself be in a repository).
    const src = buildSource(bare);
    const info = collectBuildInfo({ ...src, env: {}, git: (args) => { process.env.GIT_CEILING_DIRECTORIES = tmpdir(); try { return src.git(args); } finally { delete process.env.GIT_CEILING_DIRECTORIES; } } });
    assert.deepEqual({ ...info, builtAt: '' }, { version: '0.9.3', commit: '', dirty: false, builtAt: '' });
  } finally {
    rmSync(bare, { recursive: true, force: true });
  }
});

test('a git that is not there does not stop the build', () => {
  const path = process.env.PATH;
  process.env.PATH = '';
  try {
    assert.equal(buildSource(ROOT).git(['rev-parse', '--short=7', 'HEAD']), null);
  } finally {
    process.env.PATH = path;
  }
});

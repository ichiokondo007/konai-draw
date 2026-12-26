// What scripts/build.mjs writes into the bundles (src/core/buildInfo.ts reads it): the version, the commit and
// the time of the build. Nothing here may stop a build: with no git, or outside a repository, the commit is ''.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBuildInfo } from '../src/core/buildInfo.ts';
import type { BuildInfo } from '../src/core/buildInfo.ts';

export interface BuildSource {
  /** The repository's folder (package.json is in it). */
  root: string;
  env: Readonly<Record<string, string | undefined>>;
  now: Date;
  /** git's answer to these arguments, run in `root`; null when it could not be run or failed. */
  git: (args: readonly string[]) => string | null;
  /** A file's text; null when it cannot be read. */
  read: (file: string) => string | null;
}

function json(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The commit GitHub Actions is building, or '' elsewhere. For a pull request that is the branch's own last commit
 * (the one the pull request's page shows): GITHUB_SHA is there the merge commit made for the run, which nobody
 * can look up afterwards.
 */
function ciCommit(src: BuildSource): string {
  const { env } = src;
  if (!env.GITHUB_SHA) return '';
  if (env.GITHUB_EVENT_NAME === 'pull_request' && env.GITHUB_EVENT_PATH) {
    const event = json(src.read(env.GITHUB_EVENT_PATH));
    if (event && typeof event === 'object' && 'pull_request' in event) {
      const pr: unknown = event.pull_request;
      if (pr && typeof pr === 'object' && 'head' in pr) {
        const head: unknown = pr.head;
        if (head && typeof head === 'object' && 'sha' in head && typeof head.sha === 'string') return head.sha;
      }
    }
  }
  return env.GITHUB_SHA;
}

/** Whether a build here ought to find a commit: on GitHub Actions, or in a folder that is a repository's top. The checks ask for one then. */
export function commitExpected(src: BuildSource): boolean {
  return !!src.env.GITHUB_SHA || src.read(join(src.root, '.git', 'HEAD')) !== null || src.read(join(src.root, '.git')) !== null;
}

export function collectBuildInfo(src: BuildSource): BuildInfo {
  const pkg = json(src.read(join(src.root, 'package.json')));
  const version = pkg && typeof pkg === 'object' && 'version' in pkg ? pkg.version : undefined;
  const fromCi = ciCommit(src).trim().toLowerCase();
  // git is asked only when this folder is the top of its own repository (--show-cdup: nothing to climb). Sources
  // unpacked inside some other repository would else be given that one's commit.
  const own = !fromCi && (src.git(['rev-parse', '--show-cdup']) ?? 'no').trim() === '';
  const commit = fromCi || (own ? (src.git(['rev-parse', '--short=7', 'HEAD']) ?? '').trim().toLowerCase() : '');
  // A CI checkout is the commit as it is. Elsewhere: any change git sees (files it does not know included).
  const dirty = !fromCi && commit !== '' && (src.git(['status', '--porcelain']) ?? '').trim() !== '';
  // KONAI_BUILT_AT: the time to write in place of the clock's. check-package builds out/ again to compare it with
  // what is in a package, byte for byte: it gives the package's own time (anything of another form is ignored).
  const given = readBuildInfo({ builtAt: src.env.KONAI_BUILT_AT }).builtAt;
  return readBuildInfo({ version, commit, dirty, builtAt: given || `${src.now.toISOString().slice(0, 19)}Z` });
}

/** The real thing: this repository, this process's environment, the git on the PATH. */
export function buildSource(root: string): BuildSource {
  return {
    root,
    env: process.env,
    now: new Date(),
    git: (args) => {
      try {
        return execFileSync('git', [...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000, windowsHide: true });
      } catch {
        return null;
      }
    },
    read: (file) => {
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return null;
      }
    },
  };
}

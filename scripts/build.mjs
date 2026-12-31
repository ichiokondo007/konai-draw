// Bundles the app with esbuild into out/ (not in Git): out/app.js, out/main.cjs, out/preload.cjs, out/mcp.cjs and out/mermaid.cjs,
// and writes out/build-info.json (which build this is; the same is written into the bundles). Type checking is `npm run typecheck`.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSource, collectBuildInfo } from './buildInfo.ts';
import { buildReport } from '../src/core/buildInfo.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

// Which build this is (version, commit, time), written into every bundle: src/core/buildInfo.ts reads it.
const info = collectBuildInfo(buildSource(root));
const define = { __KONAI_BUILD__: JSON.stringify(info) };
console.log(`build: ${buildReport(info)}`);
// The same as a file, for a script to read from a package (scripts/check-package.mjs); the app does not read it.
mkdirSync(join(root, 'out'), { recursive: true });
writeFileSync(join(root, 'out', 'build-info.json'), `${JSON.stringify(info, null, 2)}\n`);

// The page's script: the renderer with rough.js, as one ES module.
await build({
  absWorkingDir: root,
  entryPoints: ['src/app.ts'],
  outfile: 'out/app.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  logLevel: 'warning',
  define,
});

// The main process and the preload: Node.js (Electron) scripts, CommonJS, with electron left to Electron.
for (const name of ['main', 'preload']) {
  await build({
    absWorkingDir: root,
    entryPoints: [`src/main/${name}.ts`],
    outfile: `out/${name}.cjs`,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['electron'],
    logLevel: 'warning',
    define,
  });
}

// The MCP server (src/mcp/): a Node.js script for Claude Code and other MCP clients, run with node or with
// konai-draw --mcp. Its packages (the MCP SDK, zod) are bundled in, so the package needs no node_modules.
// Mermaid is a file of its own beside it (out/mermaid.cjs), read when a Mermaid text is first drawn: in one file
// the server would start about 45 ms later every time.
const mermaidApart = {
  name: 'mermaid-apart',
  setup: (b) => b.onResolve({ filter: /\/mermaidPackages\.ts$/ }, (args) => (args.kind === 'entry-point' ? undefined : { path: './mermaid.cjs', external: true })),
};
for (const [entry, name] of [['src/mcp/server.ts', 'mcp'], ['src/core/mermaidPackages.ts', 'mermaid']]) {
  await build({
    absWorkingDir: root,
    entryPoints: [entry],
    outfile: `out/${name}.cjs`,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    external: ['electron'],
    // require, not import(): it reads from inside the app's package (asar) too.
    supported: { 'dynamic-import': false },
    plugins: [mermaidApart],
    logLevel: 'warning',
    define,
  });
}

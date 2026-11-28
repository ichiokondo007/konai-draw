// Bundles the app with esbuild into out/ (not in Git): out/app.js, out/main.cjs and out/preload.cjs. Type checking is `npm run typecheck`.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

// The page's script: the renderer with rough.js, as one ES module.
await build({
  absWorkingDir: root,
  entryPoints: ['src/app.ts'],
  outfile: 'out/app.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  logLevel: 'warning',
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
  });
}

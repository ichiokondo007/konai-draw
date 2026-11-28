// Bundles the app with esbuild into out/ (not in Git). Type checking is `npm run typecheck`.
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

// Bundles the Electron main process and the sandboxed preload scripts with esbuild.
import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node22', format: 'cjs', sourcemap: false, logLevel: 'warning', external: ['electron'] };

await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'out/main/index.js' });
await build({
  ...common,
  entryPoints: { main: 'src/preload/main.ts', overlay: 'src/preload/overlay.ts', capture: 'src/preload/capture.ts' },
  outdir: 'out/preload',
});
console.log('built out/main and out/preload');

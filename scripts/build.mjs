import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await Promise.all([
  build({
    entryPoints: ['src/main.ts', 'src/cleanup.ts'],
    outdir: 'dist', outExtension: { '.js': '.mjs' },
    bundle: true, packages: 'external', platform: 'node', format: 'esm',
  }),
  build({
    entryPoints: ['src/preload.ts'], outfile: 'dist/preload.cjs',
    bundle: true, external: ['electron'], platform: 'node', format: 'cjs',
  }),
  build({
    entryPoints: ['src/settings.tsx', 'src/activity.ts', 'src/capture.ts'],
    outdir: 'dist', bundle: true, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
  ...['settings.html', 'activity.html', 'capture.html', 'pcm.js', 'style.css'].map(
    file => copyFile('src/' + file, 'dist/' + file),
  ),
  ...['voice-me-mark.png', 'voice-me-tray@2x.png'].map(
    file => copyFile('assets/' + file, 'dist/' + file),
  ),
]);

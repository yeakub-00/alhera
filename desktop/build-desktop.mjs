import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

console.log('1/2 Building frontend (vite build)...');
execSync('npx vite build', { cwd: rootDir, stdio: 'inherit' });

console.log('2/3 Bundling offline Express backend (esbuild)...');
fs.mkdirSync(path.join(rootDir, 'dist-server'), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, 'server.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: path.join(rootDir, 'dist-server', 'server.mjs'),
  banner: {
    js: `import { createRequire as __mfmCreateRequire } from 'node:module';
const require = __mfmCreateRequire(import.meta.url);`,
  },
  external: ['vite', 'esbuild', 'electron'],
  sourcemap: false,
  logLevel: 'info',
});

console.log('3/3 Bundling Electron main + preload + electron-updater (esbuild)...');
await esbuild.build({
  entryPoints: [path.join(rootDir, 'desktop', 'main.cjs')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: path.join(rootDir, 'dist-server', 'main.cjs'),
  external: ['electron'],
  sourcemap: false,
  logLevel: 'info',
});

await esbuild.build({
  entryPoints: [path.join(rootDir, 'desktop', 'preload.cjs')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: path.join(rootDir, 'dist-server', 'preload.cjs'),
  external: ['electron'],
  sourcemap: false,
  logLevel: 'info',
});

console.log('Done! Frontend dist/, server.mjs, main.cjs, and preload.cjs are ready.');

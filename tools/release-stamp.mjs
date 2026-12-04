import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function stampHash(root, paths) {
  const hash = createHash('sha256');
  const worker = path.resolve(root, 'sw.js');
  for (const file of [...paths].sort()) {
    const filename = path.resolve(root, file);
    if (file === './' || filename === worker) continue;
    hash.update(file + '\0');
    hash.update(readFileSync(filename));
  }
  return hash.digest('hex');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { default: { VERSION, PRECACHE } } = await import('../sw.js');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const hash = stampHash(root, PRECACHE).slice(0, 10);
  if (VERSION.split('-').at(-1) !== hash) {
    if (process.argv.includes('--check')) {
      console.error('sw.js の VERSION が古い。node tools/release-stamp.mjs を実行する');
      process.exitCode = 1;
    } else {
      const worker = path.join(root, 'sw.js');
      const source = readFileSync(worker, 'utf8');
      const date = new Date().toISOString().slice(0, 10);
      writeFileSync(worker, source.replace(/^const VERSION = '[^']*';$/m, `const VERSION = '${date}-${hash}';`));
    }
  }
}

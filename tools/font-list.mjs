import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function neededFiles(texts, css) {
  const points = new Set();
  for (const text of [...texts, '円万億▲▼―−＋±％０１２３４５６７８９']) {
    for (const char of text) points.add(char.codePointAt(0));
  }
  for (let point = 0x20; point <= 0x7E; point++) points.add(point);
  const codePoints = [...points];
  const files = new Set();

  for (const [, face] of css.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const range = face.match(/\bunicode-range\s*:\s*([^;]+)/i);
    if (!range) continue;

    const matches = range[1].split(',').some((value) => {
      const parts = value.trim().match(/^U\+([0-9a-f?]{1,6})(?:-([0-9a-f]{1,6}))?$/i);
      if (!parts) return false;
      const [, start, end] = parts;
      const min = parseInt(start.replace(/\?/g, '0'), 16);
      const max = parseInt(end ?? start.replace(/\?/g, 'F'), 16);
      return codePoints.some((point) => point >= min && point <= max);
    });
    if (!matches) continue;

    for (const [, url] of face.matchAll(/url\(\s*['"]?([^'"\s)]+\.woff2)['"]?\s*\)/gi)) {
      files.add('assets/fonts/' + path.posix.basename(url));
    }
  }
  return [...files].sort();
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const root = new URL('../', import.meta.url);
  const read = (file) => readFileSync(new URL(file, root), 'utf8');
  const scripts = readdirSync(new URL('js/', root), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'));
  const texts = [read('index.html'), ...scripts.map((entry) => read('js/' + entry.name))];
  const output = JSON.stringify({ files: neededFiles(texts, read('css/fonts.css')) }) + '\n';
  const file = 'assets/fonts/needed.json';

  if (process.argv.includes('--check')) {
    try {
      if (read(file) !== output) process.exitCode = 1;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      process.exitCode = 1;
    }
  } else {
    writeFileSync(new URL(file, root), output);
  }
}

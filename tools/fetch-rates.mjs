// 同梱の為替を、先月までの月末の値で更新する。
import { readFile, writeFile } from 'node:fs/promises';
import dataset from '../js/dataset.js';

const file = new URL('../js/real-data.js', import.meta.url);
const today = new Date();
const start = '1999-01';
const { end, series } = await dataset.fetchMonthly(fetch, start, today);
const input = await readFile(file, 'utf8');
const fields = [
  '    start: ' + JSON.stringify(start) + ',',
  '    end: ' + JSON.stringify(end) + ',',
  '    fetched: ' + JSON.stringify(today.toISOString().slice(0, 10)) + ',',
  '    series: {',
  Object.entries(series).map(([key, values]) => '      ' + key + ': ' + JSON.stringify(values)).join(',\n'),
  '    },'
].join('\n');
const pattern = /^    start: [^\n]+\n    end: [^\n]+\n    fetched: [^\n]+\n    series: \{\n[\s\S]*?^    \},$/m;
if (!pattern.test(input)) throw new Error('同梱の為替の記録が見つかりません。');
await writeFile(file, input.replace(pattern, fields));
console.log(start + ' から ' + end + ' までの為替を更新しました。');

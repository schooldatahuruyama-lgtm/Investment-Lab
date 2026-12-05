// 為替の記録と先生が用意した価格の読み込み
const test = require('node:test');
const assert = require('node:assert/strict');
const dataset = require('../js/dataset.js');
const data = require('../js/real-data.js');

const start = '2008-01';
const months = 36;
const length = 12 + months + 1;
const replay = { kind: 'replay', start };
const firstExtra = dataset.ymAdd(data.end, 1);
const extra = { start: firstExtra, end: dataset.ymAdd(data.end, 2), USD: [151, 149], EUR: [165, 164], AUD: [99, 101] };
const custom = { id: 'c1', name: '練習商品', prices: Array(length).fill(1235) };

test('同梱の記録は全通貨で同じ月を持つ', () => {
  const count = dataset.ymIndex(data.end) - dataset.ymIndex(data.start) + 1;
  assert.equal(data.start, '1999-01');
  for (const key of ['USD', 'EUR', 'AUD']) {
    assert.equal(data.series[key].length, count);
    assert.ok(data.series[key].every(rate => Number.isFinite(rate) && rate >= 1 && rate <= 1000));
  }
  assert.equal(data.events.length, 24);
  assert.equal(Object.hasOwn(data.events.find(event => event.ym === '2011-10'), 'like'), false);
});

test('年月の計算と表示は年をまたぎ、不正な年月は null', () => {
  assert.equal(dataset.ymAdd('2008-01', -1), '2007-12');
  assert.equal(dataset.ymAdd('2008-01', 12), '2009-01');
  assert.equal(dataset.ymLabel('2008-09'), '2008年9月');
  for (const ym of ['2008-00', '2008-13', '2008-1', '2008-01\n', '0000-01', 200801, null]) {
    assert.equal(dataset.ymIndex(ym), null);
    assert.equal(dataset.ymAdd(ym, 0), null);
    assert.equal(dataset.ymLabel(ym), null);
  }
});

test('範囲・追加の為替・先生の商品の指定をたしかめる', () => {
  for (const spec of [undefined, { kind: 'fiction' }]) {
    assert.ok(dataset.validateSpec(spec, months).ok);
    assert.equal(dataset.resolve(spec, months), null);
  }
  assert.ok(dataset.validateSpec({ ...replay, extra, custom: [custom] }, months).ok);
  for (const spec of [
    { ...replay, start: '1999-06' }, { ...replay, start: data.end }, { ...replay, other: true },
    { kind: 'fiction', start }, { ...replay, extra: { ...extra, end: dataset.ymAdd(extra.end, 1) } },
    { ...replay, extra: { end: extra.end, USD: extra.USD, EUR: extra.EUR, AUD: extra.AUD } },
    { ...replay, extra: { ...extra, start: dataset.ymAdd(data.start, -1) } },
    { ...replay, extra: { ...extra, USD: [100] } }, { ...replay, extra: { ...extra, USD: [100, 0] } },
    { ...replay, extra: { ...extra, USD: [100, NaN] } }, { ...replay, extra: { ...extra, other: [] } },
    ...[
      Array(6).fill(custom), [{ ...custom, name: 'あ'.repeat(21) }], [{ ...custom, prices: [1] }],
      [{ ...custom, name: ' 練習' }], [custom, custom], [{ ...custom, unit: '口' }],
      ...[Infinity, 0, 1234.5, 10000001].map(price => [{ ...custom, prices: [...custom.prices.slice(1), price] }]),
      Array(1)
    ].map(items => ({ ...replay, custom: items }))
  ]) {
    const result = dataset.validateSpec(spec, months);
    assert.equal(result.ok, false);
    assert.ok(result.reason);
    assert.deepEqual(dataset.resolve(spec, months), { error: result.reason });
  }
});

test('追加した月まで記録を切り出す', () => {
  const latest = dataset.latestStart(months, extra);
  assert.equal(latest, dataset.ymAdd(dataset.latestStart(months), 2));
  const result = dataset.resolve({ kind: 'real', start: latest, extra, custom: [custom] }, months);
  assert.equal(result.series.USD.length, length);
  assert.deepEqual(result.series.USD.slice(-2), extra.USD);
  assert.deepEqual(result.series.EUR.slice(-2), extra.EUR);
  assert.deepEqual(result.series.AUD.slice(-2), extra.AUD);
  assert.deepEqual(result.custom, [custom]);
});

test('同梱の記録が新しくなっても、追加した月の値を再現できる', () => {
  const spec = dataset.latestSpec(months, extra);
  const before = dataset.resolve(spec, months);
  const { end, series } = data;
  try {
    for (const added of [1, 3]) {
      data.end = dataset.ymAdd(end, added);
      data.series = Object.fromEntries(Object.entries(series).map(([key, values]) =>
        [key, values.concat(Array(added).fill(200))]));
      assert.ok(dataset.validateSpec(spec, months).ok);
      assert.deepEqual(dataset.resolve(spec, months).series, before.series);
      assert.equal(dataset.latestStart(months, extra), spec.start);
    }
  } finally {
    Object.assign(data, { end, series });
  }
});

test('同梱の記録と追加の記録にすき間がある場合は使えない', () => {
  const gap = { ...extra, start: dataset.ymAdd(extra.start, 1), end: dataset.ymAdd(extra.end, 1) };
  assert.equal(dataset.validateSpec({ ...replay, extra: gap }, months).ok, false);
});

const rows = Array.from({ length }, (_, i) => dataset.ymAdd(start, i - 12) + ',1234.5');
const csv = (header, values = rows) => [header, ...values].join('\r\n');

test('CSV の小数、全角、BOM、CRLF、前後の空白を読める', () => {
  for (const text of [
    csv('年月,練習商品'),
    csv('\uFEFF 年月 ， 練習商品 ', rows.map(row => ' ' + row.replace(/[0-9,.]/g,
      char => String.fromCharCode(char.charCodeAt(0) + 0xFEE0)) + ' ')) + '\r\n'
  ]) assert.deepEqual(dataset.parseCsv(text, start, months), { ok: true, custom: [custom], errors: [] });
  const quoted = dataset.parseCsv(csv('年月,"練習, ""商品"""'), start, months);
  assert.deepEqual(quoted.custom, [{ ...custom, name: '練習, "商品"' }]);
});

test('CSV で 0.5 円と 1,000 万円を取りこめる', () => {
  const text = csv('年月,練習商品', ['2007-01,0.5', '2007-02,10000000', ...rows.slice(2)]);
  const result = dataset.parseCsv(text, start, months);
  assert.ok(result.ok);
  assert.deepEqual(result.custom[0].prices.slice(0, 2), [1, 10000000]);
});

test('CSV の行の不足・重複・順番・価格・見出しの誤りを行番号つきで返す', () => {
  for (const [text, line, message] of [
    ['', 1, /入力/],
    [csv('年月,練習商品', rows.slice(0, -1)), length + 1, /足り/],
    [csv('年月,練習商品', [rows[0], ...rows]), 3, /重複/],
    [csv('年月,練習商品', [rows[1], rows[0], ...rows.slice(2)]), 2, /順番/],
    ...['円', '0.49', '10000000.1'].map(price =>
      [csv('年月,練習商品', ['2007-01,' + price, ...rows.slice(1)]), 2, /^価格は 1 円から 1,000 万円までにしてください。$/]),
    [csv('年月,a,b,c,d,e,f'), 1, /5 つ/],
    [csv('年月,a,a'), 1, /重複/]
  ]) {
    const result = dataset.parseCsv(text, start, months);
    assert.equal(result.ok, false);
    assert.deepEqual(result.custom, []);
    assert.ok(result.errors.some(error => error.line === line && message.test(error.message)));
  }
});

const today = new Date(dataset.ymAdd(extra.end, 1) + '-10T00:00:00Z');
const monthStart = Date.parse(today.toISOString().slice(0, 7) + '-01T00:00:00Z');
const lastDay = new Date(monthStart - 86400000).toISOString().slice(0, 10);
function response(url) {
  const base = new URL(url).searchParams.get('base');
  return {
    ok: true,
    json: async () => ({ base, rates: {
      [extra.end + '-25']: { JPY: extra[base][1] }, [firstExtra + '-25']: { JPY: extra[base][0] },
      [extra.end + '-04']: { JPY: 100 }, [today.toISOString().slice(0, 10)]: { JPY: 200 }
    } })
  };
}

test('追加の為替を通貨ごとに取り、完了した月の最後の日付を使う', async () => {
  const urls = [];
  const fetchFn = async url => { urls.push(url); return response(url); };
  assert.equal(await dataset.fetchExtra(fetchFn, new Date(firstExtra + '-05T00:00:00Z')), null);
  assert.deepEqual(urls, []);
  assert.deepEqual(await dataset.fetchExtra(fetchFn, today), extra);
  assert.deepEqual(urls, ['USD', 'EUR', 'AUD'].map(base =>
    'https://api.frankfurter.dev/v1/' + firstExtra + '-01..' + lastDay + '?base=' + base + '&symbols=JPY'));
});

test('取得の失敗・月が飛んだ応答・形の違う応答を断る', async () => {
  for (const fetchFn of [
    async () => { throw new Error('通信できません'); },
    async () => ({ ok: false }),
    async () => ({ ok: true, json: async () => ({ rates: [] }) }),
    async () => ({ ok: true, json: async () => ({ rates: { [extra.end + '-25']: { JPY: 100 } } }) }),
    async () => ({ ok: true, json: async () => ({ rates: { [firstExtra + '-25']: { JPY: '100' } } }) })
  ]) assert.equal(await dataset.fetchExtra(fetchFn, today), null);
});

test('5 秒で応答を待つのをやめ、通信の中止を伝える', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals = [];
  const result = dataset.fetchExtra((url, { signal }) => {
    signals.push(signal);
    return new Promise(() => {});
  }, today);
  t.mock.timers.tick(4999);
  assert.ok(signals.every(signal => !signal.aborted));
  t.mock.timers.tick(1);
  assert.equal(await result, null);
  assert.equal(signals.length, 3);
  assert.ok(signals.every(signal => signal.aborted));
});

// 市場の計算の確認
const test = require('node:test');
const assert = require('node:assert');
const config = require('../js/config.js');
const data = require('../js/data.js');
const market = require('../js/market.js');

test('同じ種なら完全に同じ。種がちがえばちがう', () => {
  const a = market.generateMarket(42, 36), b = market.generateMarket(42, 36), c = market.generateMarket(43, 36);
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(a.prices, c.prices);
});

test('期間 12・36・60 で長さが合い、開始の価格がそろう', () => {
  config.PERIODS.forEach(months => {
    const m = market.generateMarket(5, months);
    market.products().forEach(p => {
      assert.strictEqual(m.prices[p.id].length, config.HISTORY + months + 1);
      assert.strictEqual(market.priceAt(m, p.id, 0), p.start);
    });
    assert.strictEqual(m.news.length, config.HISTORY + months + 1);
  });
});

test('100 個の種で 60 か月: 価格はすべて整数で下限以上、預金は下がらない', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const m = market.generateMarket(seed * 7919, 60);
    market.products().forEach(p => {
      m.prices[p.id].forEach((v, i) => {
        assert.ok(Number.isInteger(v) && v >= config.PRICE_FLOOR, p.id + ' ' + v);
        if (p.type === 'deposit' && i > 0) assert.ok(v >= m.prices[p.id][i - 1]);
      });
    });
    m.rates.forEach(r => assert.ok(r >= config.RATE_MIN && r <= config.RATE_MAX));
  }
});

function vol(list) {
  const r = [];
  for (let i = 1; i < list.length; i++) r.push(Math.log(list[i] / list[i - 1]));
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - mean) * (b - mean), 0) / r.length);
}

test('ゆれの大きさ: 暗号資産 > 株 > 投資信託 > 債券', () => {
  const sum = {};
  for (let seed = 1; seed <= 60; seed++) {
    const m = market.generateMarket(seed * 104729, 60);
    market.products().forEach(p => { sum[p.id] = (sum[p.id] || 0) + vol(m.prices[p.id]); });
  }
  const stocks = market.products().filter(p => p.type === 'stock');
  const stockAvg = stocks.reduce((a, p) => a + sum[p.id], 0) / stocks.length;
  assert.ok(sum.c_picoin > stockAvg * 1.5);
  stocks.forEach(p => assert.ok(sum[p.id] > sum.f_japan, p.id));
  assert.ok(sum.f_japan > sum.f_world);
  assert.ok(sum.f_world > sum.b_kokusai);
  assert.ok(sum.b_kokusai > sum.d_teiki);
});

test('ニュースの向きと値動き: 同じ向きが多いが、必ずではない', () => {
  let same = 0, total = 0, rateDown = 0, rateTotal = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const m = market.generateMarket(seed * 31337, 60, { debug: true });
    m.debug.forEach((evs, i) => {
      if (i >= m.debug.length - 1 || evs.length !== 1) return; // 1 本だけの月で見る
      const ev = evs[0];
      market.products().forEach(p => {
        const base = market.baseEffect(ev.tpl, p, ev.targetId);
        if (Math.abs(base) < 0.05) return;
        const move = m.prices[p.id][i + 1] - m.prices[p.id][i];
        if (move === 0) return;
        total++;
        if (Math.sign(move) === Math.sign(base)) same++;
      });
      if (ev.id === 'rate_up') {
        rateTotal++;
        if (m.prices.b_kokusai[i + 1] < m.prices.b_kokusai[i]) rateDown++;
      }
    });
  }
  const ratio = same / total;
  assert.ok(total > 500);
  assert.ok(ratio > 0.55 && ratio < 0.85, 'ratio ' + ratio);
  assert.ok(rateDown / rateTotal > 0.5, 'bond ' + rateDown / rateTotal);
});

test('先の月のニュースと業績は返さない。公開の結果に効果は入っていない', () => {
  const m = market.generateMarket(99, 36);
  assert.strictEqual(m.debug, undefined);
  market.newsUpTo(m, 5).forEach(n => { assert.ok(n.month <= 5); assert.strictEqual(n.effects, undefined); assert.strictEqual(n.k, undefined); });
  market.newsFor(m, 's_mirai', 5).forEach(n => assert.ok(n.month <= 5));
  const e = market.latestEarnings(m, 's_mirai', 5);
  assert.ok(e && e.month <= 5 && e.month === 3);
  assert.ok(['好調', 'ふつう', '不調'].includes(e.label));
  assert.strictEqual(market.latestEarnings(m, 'g_gold', 5), null);
});

test('series と changePct', () => {
  const m = market.generateMarket(3, 12);
  const s = market.series(m, 's_aozora', -12, 4);
  assert.strictEqual(s.length, 17);
  assert.strictEqual(s[12].value, 1800);
  assert.strictEqual(market.series(m, 's_aozora', -99, 99).length, 25);
  assert.strictEqual(market.changePct(m, 's_aozora', 0, 0), 0);
  assert.strictEqual(market.priceAt(m, 'nope', 0), null);
});

test('先生のニュースがなければ変更前の市場と同じ', () => {
  const { createHash } = require('node:crypto');
  const hashes = [
    [1, 12, 'eefc2acc6b466afa3dfdaa4d93843b5c26d40355fa9ccd199897257fa2fb70f0'],
    [1, 36, '7895928cabed55754eaa2fd96cccd529867cfcf43e65a9a44f5aa97153a12355'],
    [1, 60, '14b45ed55ed1b1d6c5e1fac5b0f6d1462b6b1f5747a8e51dd1dc07495a98eb45'],
    [12345, 12, 'a9d6da2963e466c571364e2fe728b610580ccb7f9576f5e7f3eae59d8adbf9b5'],
    [12345, 36, '0f8ff25a39695d6e8a44b713c58f0923d0e1296a57a74dc625342163826bd688'],
    [12345, 60, '578e01f74490148a12df097a7cbbf83c2cf7185443a8f893ba50f65c131fecf3'],
    [4294967295, 12, 'ccbc259d418988440439bfb909cf3cb107e2230596a2d3877b6e69f8080d2546'],
    [4294967295, 36, '4a66edc121a976aca15be5eae4c69ce67eba236a47c0a57ebf10aace2a4b8667'],
    [4294967295, 60, 'bb5c2ab74e22fdf8e80343764e173654fe6526e3fcc8705312fd50849162b614']
  ];
  for (const [seed, months, expected] of hashes) {
    for (const opts of [undefined, ...[undefined, {}, null, [], 'x', { 0: [] }].map(forced => ({ forced }))]) {
      const json = JSON.stringify(market.generateMarket(seed, months, opts));
      assert.equal(createHash('sha256').update(json).digest('hex'), expected);
    }
  }
});

test('先生のニュースは当月の末尾に加わり、当月までの価格と元のニュースを保つ', () => {
  const base = market.generateMarket(3, 12);
  for (const month of [0, 3, 11]) {
    const original = market.newsAt(base, month);
    const id = data.NEWS.find(tpl => !original.some(item => item.id === tpl.id)).id;
    const m = market.generateMarket(3, 12, { forced: { [month]: [id] } });
    const index = base.history + month;
    assert.deepEqual(m.news.slice(0, index), base.news.slice(0, index));
    assert.deepEqual(m.news.slice(index + 1), base.news.slice(index + 1));
    assert.deepEqual(m.news[index].slice(0, -1), original);
    assert.equal(m.news[index].length, original.length + 1);
    assert.equal(m.news[index].at(-1).key, month + '-f-' + id);
    assert.equal(m.news[index].at(-1).forced, true);
    assert.deepEqual(m.earnings, base.earnings);
    for (const [product, prices] of Object.entries(m.prices)) {
      assert.deepEqual(prices.slice(0, index + 1), base.prices[product].slice(0, index + 1));
      assert.ok(prices.every(price => Number.isInteger(price) && price >= config.PRICE_FLOOR));
    }
    assert.ok(m.prices.d_teiki.every((price, i, prices) => !i || price >= prices[i - 1]));
  }
});

test('先生のニュースごとの乱数と値動きは追加順に左右されない', () => {
  const seed = 3, month = 3;
  const base = market.generateMarket(seed, 12);
  const original = market.newsAt(base, month);
  const [first, second] = data.NEWS.filter(tpl => !original.some(item => item.id === tpl.id))
    .sort((a, b) => Number(b.target === 'stock') - Number(a.target === 'stock')).map(tpl => tpl.id);
  const generate = ids => market.generateMarket(seed, 12, { forced: { [month]: ids }, debug: true });
  const one = generate([first]), both = generate([first, second]), reversed = generate([second, first]);
  const added = m => market.newsAt(m, month).slice(original.length);
  assert.deepEqual(added(one), added(both).slice(0, 1));
  assert.deepEqual(added(both), added(reversed).reverse());
  const effect = (m, id) => m.debug[m.history + month].find(ev => ev.id === id);
  assert.deepEqual(effect(one, first), effect(both, first));
  for (const id of [first, second]) assert.deepEqual(effect(both, id), effect(reversed, id));
  assert.deepEqual(both.prices, reversed.prices);
  assert.deepEqual(both.rates, reversed.rates);
});

test('範囲外の月、知らない id、重複、上限超えを捨て、連番キーを受け付ける', () => {
  const seed = 3, months = 12;
  const base = market.generateMarket(seed, months);
  const month = base.news.findIndex((items, i) => i >= base.history && items.length) - base.history;
  const duplicate = market.newsAt(base, month)[0].id;
  const [a, b, c, d] = data.NEWS.map(tpl => tpl.id).filter(id => id !== duplicate);
  const forced = { '-1': [a], 12: [a], '1.5': [a], abc: [a], [month]: ['unknown', duplicate, a, a, b, c, d] };
  assert.deepEqual(market.normalizeForced(forced, months), { [month]: [duplicate, a, b] });
  const m = market.generateMarket(seed, months, { forced });
  assert.deepEqual(m, market.generateMarket(seed, months, { forced: { [month]: [a, b] } }));
  assert.deepEqual(market.normalizeForced({ 3: { 0: a } }, months), { 3: [a] });
  assert.deepEqual(market.generateMarket(seed, months, { forced: { 3: { 0: a } } }),
    market.generateMarket(seed, months, { forced: { 3: [a] } }));
});

test('金利のニュースはその月の金利と翌月までの預金価格に反映される', () => {
  let larger = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const m = market.generateMarket(seed, 12, { forced: { 0: ['rate_up'] }, debug: true });
    const h = m.history;
    const prices = m.prices.d_teiki;
    assert.strictEqual(m.rates.length, h + m.months + 1);
    m.debug.forEach((events, i) => {
      const before = i === 0 ? config.RATE_START : m.rates[i - 1];
      const change = events.reduce((sum, ev) => sum + (ev.tpl.effects.rate || 0) * Math.max(ev.k, 0), 0);
      assert.ok(Math.abs(m.rates[i] - Math.max(config.RATE_MIN, Math.min(config.RATE_MAX, before + change))) < 1e-12);
      if (events.every(ev => !ev.tpl.effects.rate)) assert.strictEqual(m.rates[i], before);
    });
    const raised = m.debug[h].find(ev => ev.id === 'rate_up');
    if (!raised || raised.k <= 0 || m.debug[h].some(ev => ev.id === 'rate_down') || m.rates[h - 1] === config.RATE_MAX) continue;
    assert.ok(m.rates[h] > m.rates[h - 1]);
    const previousGain = prices[h] - prices[h - 1];
    const gain = prices[h + 1] - prices[h];
    assert.strictEqual(gain, Math.round(prices[h] * m.rates[h] / 12));
    assert.ok(gain >= previousGain);
    const oldRateGain = Math.round(prices[h] * m.rates[h - 1] / 12);
    if (gain > oldRateGain) larger++;
  }
  assert.ok(larger > 0);
});

test('先生の金利ニュースは当月から金利を変える', () => {
  const month = 3;
  let changed = false;
  for (let seed = 1; seed <= 20; seed++) {
    const base = market.generateMarket(seed, 12);
    const m = market.generateMarket(seed, 12, { forced: { [month]: ['rate_up'] } });
    const index = m.history + month;
    assert.deepEqual(m.rates.slice(0, index), base.rates.slice(0, index));
    assert.ok(m.rates.every(rate => rate >= config.RATE_MIN && rate <= config.RATE_MAX));
    if (m.rates[index] !== base.rates[index]) changed = true;
  }
  assert.ok(changed);
});

test('Firebase の月とニュースの配列を object と同じように読む', () => {
  const array = [[null, 'rate_up'], null, ['rate_down']];
  const object = { 0: ['rate_up'], 2: ['rate_down'] };
  assert.deepEqual(market.normalizeForced(array, 12), object);
  assert.deepEqual(market.generateMarket(3, 12, { forced: array }),
    market.generateMarket(3, 12, { forced: object }));
});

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
    data.PRODUCTS.forEach(p => {
      assert.strictEqual(m.prices[p.id].length, config.HISTORY + months + 1);
      assert.strictEqual(market.priceAt(m, p.id, 0), p.start);
    });
    assert.strictEqual(m.news.length, config.HISTORY + months + 1);
  });
});

test('100 個の種で 60 か月: 価格はすべて整数で下限以上、預金は下がらない', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const m = market.generateMarket(seed * 7919, 60);
    data.PRODUCTS.forEach(p => {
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
    data.PRODUCTS.forEach(p => { sum[p.id] = (sum[p.id] || 0) + vol(m.prices[p.id]); });
  }
  const stocks = data.PRODUCTS.filter(p => p.type === 'stock');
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
      data.PRODUCTS.forEach(p => {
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

test('先生がニュースを起こす場所（Phase 2 用）', () => {
  const m = market.generateMarket(3, 12, { forced: { 2: ['recession'] } });
  assert.ok(market.newsAt(m, 2).some(n => n.id === 'recession'));
});

test('金利のニュースはその月の金利と翌月までの預金価格に反映される', () => {
  let larger = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const m = market.generateMarket(seed, 12, { forced: { 0: ['rate_up'], 12: ['rate_up'] }, debug: true });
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
    if (raised.k <= 0 || m.debug[h].some(ev => ev.id === 'rate_down') || m.rates[h - 1] === config.RATE_MAX) continue;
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

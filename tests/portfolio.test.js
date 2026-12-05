// 売買・評価・保存の確認
const test = require('node:test');
const assert = require('node:assert');
const config = require('../js/config.js');
const market = require('../js/market.js');
const pf = require('../js/portfolio.js');
const store = require('../js/store.js');

const M = market.generateMarket(2024, 12);
const fresh = () => pf.newGame({ seed: 2024, months: 12, cash: 1000000 });
const order = (o) => Object.assign({ productId: 's_aozora', qty: 10, reasons: ['growth'], note: '' }, o);

test('買うと現金が減り、総資産は変わらない。元の状態は変わらない', () => {
  const s0 = fresh();
  const r = pf.buy(s0, M, order());
  assert.ok(r.ok);
  assert.strictEqual(r.state.cash, 1000000 - 18000);
  assert.strictEqual(pf.valuation(r.state, M).total, 1000000);
  assert.strictEqual(s0.cash, 1000000);
  assert.deepStrictEqual(s0.holdings, {});
  assert.strictEqual(r.state.trades[0].no, 1);
});

test('平均の買値と、全部売ると保有から消えること', () => {
  let s = pf.buy(fresh(), M, order()).state;
  s = pf.advance(s, M);
  const p1 = market.priceAt(M, 's_aozora', 1);
  s = pf.buy(s, M, order({ qty: 30 })).state;
  assert.strictEqual(pf.valuation(s, M).items[0].avgCost, (1800 * 10 + p1 * 30) / 40);
  const before = pf.valuation(s, M).total;
  const r = pf.sell(s, M, order({ qty: 40, reasons: ['living'] }));
  assert.ok(r.ok);
  assert.strictEqual(r.state.holdings.s_aozora, undefined);
  assert.strictEqual(pf.valuation(r.state, M).total, before);
  assert.strictEqual(r.state.cash, before);
});

test('できない売買は状態を変えず、理由を返す', () => {
  const s = fresh();
  const e = (o, fn) => (fn || pf.buy)(s, M, order(o)).error;
  assert.strictEqual(e({ qty: 100000 }), 'cash');
  assert.strictEqual(e({ qty: 0 }), 'qty');
  assert.strictEqual(e({ qty: -1 }), 'qty');
  assert.strictEqual(e({ qty: 1.5 }), 'qty');
  assert.strictEqual(e({ qty: NaN }), 'qty');
  assert.strictEqual(e({ qty: '10' }), 'qty');
  assert.strictEqual(e({ productId: 'nope' }), 'product');
  assert.strictEqual(e({ reasons: [] }), 'reason');
  assert.strictEqual(e({ reasons: ['bogus'] }), 'reason');
  assert.strictEqual(e({ reasons: ['other'], note: '  ' }), 'note');
  assert.strictEqual(e({ note: 'あ'.repeat(config.NOTE_MAX + 1) }), 'note');
  assert.strictEqual(e({}, pf.sell), 'holding');
  assert.ok(pf.buy(s, M, order({ reasons: ['other'], note: '先生の話を聞いて' })).ok);
  assert.ok(pf.buy(s, M, order({ note: 'あ'.repeat(config.NOTE_MAX) })).ok);
});

test('同じ番号の取引は二重に入らない', () => {
  const r1 = pf.buy(fresh(), M, order({ no: 1 }));
  const r2 = pf.buy(r1.state, M, order({ no: 1 }));
  assert.strictEqual(r2.error, 'duplicate');
  assert.strictEqual(pf.nextNo(r1.state), 2);
});

test('月は期間をこえず、終了後は売買できない', () => {
  let s = pf.buy(fresh(), M, order()).state;
  for (let i = 0; i < 20; i++) s = pf.advance(s, M);
  assert.strictEqual(s.month, 12);
  assert.strictEqual(s.finished, true);
  assert.strictEqual(s.assetHistory.length, 13);
  assert.strictEqual(pf.buy(s, M, order()).error, 'finished');
  assert.strictEqual(pf.sell(s, M, order()).error, 'finished');
  assert.deepStrictEqual(store.validate(s), []);
});

test('どんな順で売買しても、現金と保有数は負にならない', () => {
  const rng = require('../js/rng.js').create(1);
  let s = fresh();
  for (let i = 0; i < 400; i++) {
    const o = order({ productId: rng.pick(market.products()).id, qty: rng.int(1, 300) });
    const r = (rng.next() < 0.5 ? pf.buy : pf.sell)(s, M, o);
    if (r.ok) s = r.state;
    if (i % 40 === 39) s = pf.advance(s, M);
    assert.ok(s.cash >= 0);
    Object.values(s.holdings).forEach(h => assert.ok(h.qty > 0));
  }
  assert.deepStrictEqual(store.validate(s), []);
});

test('数量の文字: 全角・カンマを受け、だめなものは null', () => {
  assert.strictEqual(pf.parseQty('１２'), 12);
  assert.strictEqual(pf.parseQty(' 1,000 '), 1000);
  ['', '0', '-1', '1.5', 'abc', '１０株', '99999999999999999999', '1e3'].forEach(t => assert.strictEqual(pf.parseQty(t), null, t));
});

test('買える最大の数量、評価、集中度、その後の値動き、ふり返り', () => {
  let s = fresh();
  const n = pf.maxBuy(s, M, 'x_union');
  assert.ok(pf.buy(s, M, order({ productId: 'x_union', qty: n })).ok);
  assert.strictEqual(pf.buy(s, M, order({ productId: 'x_union', qty: n + 1 })).error, 'cash');
  s = pf.buy(s, M, order({ qty: 100 })).state;
  s = pf.advance(s, M);
  const v = pf.valuation(s, M);
  assert.strictEqual(v.items.length, 1);
  assert.strictEqual(v.byType[0].type, 'stock');
  assert.ok(Math.abs(v.maxShare + v.cashShare - 1) < 1e-9);
  assert.strictEqual(v.total, s.assetHistory[1]);
  const out = pf.tradeOutcome(s, M, s.trades[0]);
  assert.ok(Math.abs(out.changePct - market.changePct(M, 's_aozora', 0, 1)) < 1e-9);
  assert.strictEqual(out.monthsPassed, 1);
  const s2 = pf.setReflection(s, 1, '<b>思ったより下がった</b>');
  assert.strictEqual(s2.trades[0].reflection, '<b>思ったより下がった</b>');
  assert.strictEqual(s.trades[0].reflection, '');
  assert.strictEqual(pf.setReflection(s, 1, 'あ'.repeat(201)), s);
  assert.strictEqual(pf.reasonCounts(s).find(r => r.id === 'growth').count, 1);
});

test('外貨を同じ月に 1 口ずつ買って一括で売っても、資産は変わらない', () => {
  const m = market.generateMarket(1, 12);
  const initial = pf.advance(fresh(), m);
  const o = order({ productId: 'x_union', qty: 1 });
  const first = pf.buy(initial, m, o);
  assert.ok(first.ok);
  assert.strictEqual(pf.valuation(first.state, m).total, initial.cash);
  const second = pf.buy(first.state, m, o);
  assert.ok(second.ok);
  assert.strictEqual(pf.valuation(second.state, m).total, initial.cash);
  const sold = pf.sell(second.state, m, { ...o, qty: 2 });
  assert.ok(sold.ok);
  assert.strictEqual(sold.state.cash, initial.cash);
});

test('月を進めずに 300 回売買しても総資産は変わらない', () => {
  const rng = require('../js/rng.js').create(3);
  let s = fresh();
  for (let i = 0; i < 300; i++) {
    const available = market.products().filter(p => s.holdings[p.id] || pf.maxBuy(s, M, p.id) > 0);
    const productId = rng.pick(available).id;
    const h = s.holdings[productId];
    const max = pf.maxBuy(s, M, productId);
    const sell = h && (max === 0 || rng.next() < 0.5);
    const qty = rng.int(1, sell ? h.qty : max);
    const r = (sell ? pf.sell : pf.buy)(s, M, order({ productId, qty }));
    assert.ok(r.ok);
    s = r.state;
    assert.strictEqual(pf.valuation(s, M).total, s.startCash);
  }
  assert.deepStrictEqual(store.validate(s), []);
});

test('一部売却では取得代金を按分し、全部売ると保有が消える', () => {
  let s = pf.advance(pf.buy(fresh(), M, order({ qty: 2 })).state, M);
  s = pf.buy(s, M, order({ qty: 1 })).state;
  const original = s.holdings.s_aozora.cost;
  s = pf.sell(s, M, order({ qty: 1 })).state;
  const h = s.holdings.s_aozora;
  assert.ok(Number.isInteger(h.cost) && h.cost >= 0);
  assert.deepStrictEqual(h, { qty: 2, cost: original - Math.round(original / 3) });
  const item = pf.valuation(s, M).items[0];
  assert.strictEqual(item.pnl, item.value - h.cost);
  assert.strictEqual(pf.sell(s, M, order({ qty: 2 })).state.holdings.s_aozora, undefined);
});

test('取得代金と数量が上限に近くても、按分を 1 円単位で丸める', () => {
  const s = { ...fresh(), holdings: { s_aozora: { qty: 9999901, cost: 999999999902 } } };
  assert.deepStrictEqual(store.validate(s), []);
  const r = pf.sell(s, M, order({ qty: 9999751 }));
  assert.ok(r.ok);
  assert.deepStrictEqual(r.state.holdings.s_aozora, { qty: 150, cost: 15000149 });
});

test('200 通りの現金と商品で買える最大の数量を返す', () => {
  const rng = require('../js/rng.js').create(2);
  for (let i = 0; i < 200; i++) {
    const productId = rng.pick(market.products()).id;
    const cash = rng.int(0, 3000000);
    const s = { ...fresh(), cash, month: rng.int(0, M.months - 1) };
    const n = pf.maxBuy(s, M, productId);
    assert.ok(n >= 0 && n <= config.MAX_QTY);
    if (n > 0) assert.ok(pf.buy(s, M, order({ productId, qty: n })).ok);
    if (n < config.MAX_QTY) {
      assert.strictEqual(pf.buy(s, M, order({ productId, qty: n + 1 })).error, 'cash');
    }
  }
});

test('保存: 読み書き、こわれたデータ、使えない保存先', () => {
  const mem = {};
  const st = store.create({ getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: k => { delete mem[k]; } });
  assert.ok(st.available());
  assert.deepStrictEqual(st.load(), { empty: true });
  const s = pf.advance(pf.buy(fresh(), M, order()).state, M);
  assert.ok(st.save(s));
  assert.deepStrictEqual(st.load().state, s);
  mem[config.STORE_KEY] = '{こわれた';
  assert.deepStrictEqual(st.load(), { broken: true });
  const bad = (change) => { const c = JSON.parse(JSON.stringify(s)); change(c); return store.validate(c).length > 0; };
  assert.ok(bad(c => { c.cash = -1; }));
  assert.ok(bad(c => { c.month = 13; }));
  assert.ok(bad(c => { c.months = 7; }));
  assert.ok(bad(c => { c.holdings.nope = { qty: 1, cost: 1 }; }));
  assert.ok(bad(c => { c.holdings.s_aozora.qty = -3; }));
  assert.ok(bad(c => { c.trades.push(c.trades[0]); }));
  assert.ok(bad(c => { c.assetHistory.push(1); }));
  assert.ok(bad(c => { c.v = 2; }));
  assert.ok(store.validate(null).length > 0);
  st.clear();
  assert.deepStrictEqual(st.load(), { empty: true });
  const dead = store.create({ getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } });
  assert.strictEqual(dead.available(), false);
  assert.strictEqual(dead.save(s), false);
  assert.ok(dead.load().empty);
});


test('買い足せる数は、保有数と合わせて数量の上限まで', () => {
  const s = { ...fresh(), holdings: { s_aozora: { qty: config.MAX_QTY - 1, cost: 0 } } };
  assert.strictEqual(pf.maxBuy(s, M, 's_aozora'), 1);
  assert.strictEqual(pf.buy(s, M, order({ qty: 2 })).error, 'qty');
  const r = pf.buy(s, M, order({ qty: 1 }));
  assert.ok(r.ok);
  assert.deepStrictEqual(store.validate(r.state), []);
  assert.strictEqual(pf.maxBuy(r.state, M, 's_aozora'), 0);
});

test('保存: 金額と数量の範囲を確かめる', () => {
  const s = pf.buy(fresh(), M, order()).state;
  for (const value of [Number.MAX_VALUE, config.MAX_MONEY + 1, 1.5, -1]) {
    assert.ok(store.validate({ ...s, assetHistory: [value] }).includes('assetHistory'));
    assert.ok(store.validate({ ...s, cash: value }).includes('cash'));
    assert.ok(store.validate({ ...s, holdings: { s_aozora: { qty: 1, cost: value } } }).includes('保有: s_aozora'));
    assert.ok(store.validate({ ...s, trades: [{ ...s.trades[0], price: value }] }).includes('取引 0'));
  }
  const max = config.MAX_MONEY;
  assert.deepEqual(store.validate({
    ...s, cash: max, assetHistory: [max],
    holdings: { s_aozora: { qty: 1, cost: max } },
    trades: [{ ...s.trades[0], price: max }]
  }), []);
  assert.ok(store.validate({ ...s, startCash: 123 }).includes('startCash'));
  const qty = config.MAX_QTY + 1;
  assert.ok(store.validate({ ...s, holdings: { s_aozora: { qty, cost: 0 } } }).includes('保有: s_aozora'));
  assert.ok(store.validate({ ...s, trades: [{ ...s.trades[0], qty }] }).includes('取引 0'));
});

test('保存: 取引の月は今の月までで、順番に小さくならない', () => {
  const s = pf.buy(fresh(), M, order()).state;
  assert.ok(store.validate({ ...s, trades: [{ ...s.trades[0], month: 3 }] }).includes('取引 0'));
  const next = pf.buy(pf.advance(s, M), M, order()).state;
  assert.deepStrictEqual(store.validate(next), []);
  assert.ok(store.validate({ ...next, trades: next.trades.slice().reverse() }).includes('取引 1'));
});

test('終了の印がなくても、最後の月では保存データの検証と売買で拒否する', () => {
  let s = pf.buy(fresh(), M, order()).state;
  while (s.month < s.months) s = pf.advance(s, M);
  s.finished = false;
  assert.ok(store.validate(s).includes('finished'));
  assert.strictEqual(pf.buy(s, M, order()).error, 'finished');
  assert.strictEqual(pf.sell(s, M, order()).error, 'finished');
});

test('保存: 理由の中身を確かめ、売買時には重複する理由を取りのぞく', () => {
  const o = order({ reasons: ['growth', 'other', 'growth', 'other'], note: ' 理由を書く ' });
  const r = pf.buy(fresh(), M, o);
  assert.ok(r.ok);
  const s = r.state;
  assert.deepStrictEqual(s.trades[0].reasons, ['growth', 'other']);
  assert.deepStrictEqual(store.validate(s), []);
  for (const reasons of [[], ['bogus'], ['other'], ['growth', 'growth']]) {
    assert.ok(store.validate({ ...s, trades: [{ ...s.trades[0], reasons, note: ' ' }] }).includes('取引 0'));
  }
});

test('取引は 1,000 件までで、上限をこえた保存済み記録も読みこめる', () => {
  const s = pf.buy(fresh(), M, order()).state;
  const trade = s.trades[0];
  s.trades = Array.from({ length: config.TRADES_MAX - 1 }, (_, i) => ({ ...trade, no: i + 1 }));
  const result = pf.buy(s, M, order());
  assert.ok(result.ok);
  const full = result.state;
  assert.strictEqual(full.trades.length, 1000);
  assert.deepStrictEqual(store.validate(full), []);
  const before = JSON.stringify(full);
  assert.deepStrictEqual(pf.buy(full, M, order()), { ok: false, error: 'trades' });
  assert.deepStrictEqual(pf.sell(full, M, order()), { ok: false, error: 'trades' });
  assert.strictEqual(JSON.stringify(full), before);

  full.trades.push({ ...trade, no: config.TRADES_MAX + 1 });
  assert.deepStrictEqual(store.validate(full), ['trades']);
  const local = store.create({ getItem: () => JSON.stringify(full) });
  assert.deepStrictEqual(local.load(), { state: full });
  assert.deepStrictEqual(pf.buy(full, M, order()), { ok: false, error: 'trades' });
});

test('売却後の現金が上限をこえると、どのモードでも変更せず保存できる', () => {
  for (const mode of config.MODES) {
    const initial = pf.newGame({ ...fresh(), mode });
    const s = pf.buy(initial, M, order()).state;
    s.cash = config.MAX_MONEY;
    const before = JSON.stringify(s);
    assert.deepStrictEqual(pf.sell(s, M, order()), { ok: false, error: 'money' });
    assert.strictEqual(JSON.stringify(s), before);
    let saved;
    const local = store.create({ setItem: (_, value) => { saved = value; }, getItem: () => saved });
    assert.ok(local.save(s));
    assert.deepStrictEqual(local.load(), { state: s });
  }
});

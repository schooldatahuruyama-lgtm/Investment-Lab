// 現実市場・過去再現の価格、ニュース、売買と保存
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const config = require('../js/config.js');
const data = require('../js/data.js');
const realData = require('../js/real-data.js');
const dataset = require('../js/dataset.js');
const market = require('../js/market.js');
const portfolio = require('../js/portfolio.js');
const room = require('../js/room.js');
const store = require('../js/store.js');
const life = require('../js/life.js');
const assess = require('../js/assess.js');

const replay = { kind: 'replay', start: '2008-01' };
const rateIndex = ym => dataset.ymIndex(ym) - dataset.ymIndex(realData.start);

test('架空市場は 900 通りで変更前と同じで、実際の通貨の価格がない', () => {
  const hash = createHash('sha256');
  for (const months of config.PERIODS) {
    for (let seed = 1; seed <= 300; seed++) {
      const result = market.generateMarket(seed, months);
      hash.update(JSON.stringify(result));
      for (const id of ['r_usd', 'r_eur', 'r_aud']) assert.equal(result.prices[id], undefined);
    }
  }
  assert.equal(hash.digest('hex'), '32cb8491b195e7111968ed09aaf82df802534e1c960d11373cf45a49b1cdfc47');
});

test('過去再現では 2007 年からの月末の記録を 1 口あたりの円にする', () => {
  const result = market.generateMarket(1, 36, { real: dataset.resolve(replay, 36) });
  const rates = realData.series.USD;
  const price = ym => Math.round(rates[rateIndex(ym)] * 100);
  assert.deepEqual(result.prices.r_usd.slice(0, 12),
    rates.slice(rateIndex('2007-01'), rateIndex('2008-01')).map(rate => Math.round(rate * 100)));
  assert.equal(market.priceAt(result, 'r_usd', 0), price('2008-01'));
  assert.equal(market.priceAt(result, 'r_usd', 9), price('2008-10'));
  assert.equal(result.prices.x_union, undefined);
  assert.deepEqual(result.real, { start: replay.start, source: realData.source });
});

test('会社のニュースの乱数を保ち、実際のできごとと為替のニュースを足す', () => {
  const stockNews = new Set(data.NEWS.filter(tpl => tpl.target === 'stock').map(tpl => tpl.id));
  for (const kind of ['real', 'replay']) {
    const real = dataset.resolve({ ...replay, kind }, 36);
    for (let seed = 1; seed <= 50; seed++) {
      const fiction = market.generateMarket(seed, 36);
      const result = market.generateMarket(seed, 36, { real });
      assert.deepEqual(result.news.map(items => items.filter(item => !item.real)),
        fiction.news.map(items => items.filter(item => stockNews.has(item.id))));
      assert.ok(market.newsAt(result, 8).some(item => item.real === 'event' && item.ym === '2008-09'));
    }
  }
  const real = dataset.resolve(replay, 36);
  const result = market.generateMarket(1, 36, { real, forced: { 8: ['recession'] }, debug: true });
  assert.ok(market.newsAt(result, 8).some(item => item.id === 'recession' && item.forced));
  assert.ok(result.debug[20].some(event => event.id === 'recession' && event.k === 1));
  const rates = realData.series.USD;
  for (let month = -12; month <= 36; month++) {
    const ym = dataset.ymAdd(replay.start, month);
    const index = rateIndex(ym);
    const [before, after] = rates.slice(index - 1, index + 1);
    const change = (after / before - 1) * 100;
    const item = market.newsAt(result, month).find(news => news.real === 'data');
    if (Math.abs(change) < 4) assert.equal(item, undefined);
    else {
      assert.equal(item.category, '実際の記録から');
      assert.equal(item.body, '1 ドル ' + before + '円 から ' + after + '円 になりました。');
      assert.equal(item.title, (change > 0 ? '円安' : '円高') + 'が進む（1 か月で 約 ' + Math.abs(change).toFixed(1) + '%）');
      assert.ok(result.debug[month + 12].some(event =>
        event.id === (change > 0 ? 'yen_weak' : 'yen_strong') && event.k === 1));
    }
  }
});

const order = (productId, qty = 1) => ({ productId, qty, reasons: ['growth'] });
const settings = { seed: 1, months: 60, cash: 1000000 };
const custom = { id: 'c1', name: '練習「商品」', prices: Array.from({ length: 73 }, (_, i) => 1234 + i * 10) };
const spec = { ...replay, custom: [custom] };

test('市場に出ている商品を売買し、ルームの商品制限と保存に市場を使う', () => {
  const fiction = portfolio.newGame({ ...settings, market: { kind: 'fiction' } });
  assert.equal(Object.hasOwn(fiction, 'market'), false);
  const fictionalMarket = market.generateMarket(1, 60);
  assert.equal(portfolio.buy(fiction, fictionalMarket, order('r_usd')).error, 'product');
  const meta = room.newMeta({ ...settings, owner: 'teacher-test', name: '練習', code: 'K7M4QX',
    pace: 'student', now: 1, keepUntil: 2, market: spec, products: { c1: true, r_usd: true } });
  assert.deepEqual(room.validateMeta(meta), []);
  assert.deepEqual(room.productIds(meta), ['r_usd', 'c1']);
  assert.ok(room.validateMeta({ ...meta, products: { x_union: true } }).includes('products'));
  const state = room.newState(meta);
  const result = market.generateMarket(1, 60, room.marketOptions(meta));
  assert.equal(portfolio.buy(state, result, order('x_union')).error, 'product');
  const usd = portfolio.buy(state, result, order('r_usd'));
  assert.ok(usd.ok);
  const bought = portfolio.buy(usd.state, result, order('c1', 2));
  assert.ok(bought.ok);
  assert.equal(bought.state.trades[1].price, custom.prices[12]);
  assert.deepEqual(store.validate(bought.state), []);
  assert.deepEqual(room.unpackState(room.packState(bought.state, 1), meta), { state: bought.state });
  assert.ok(store.validate({ ...bought.state, market: { ...spec, start: '1999-06' } }).includes('market'));
  assert.ok(assess.evaluate(bought.state, result).views[0].why.includes('2 種類'));
  const csv = assess.csvTrades([{ no: 1, state: bought.state, market: result }], meta);
  assert.ok(csv.includes(custom.name));
  assert.ok(csv.includes(String(custom.prices[12])));
  assert.ok(portfolio.sell(bought.state, result, order('r_usd')).ok);
});

test('人生設計で実際の通貨と先生の商品を積み立て、60 か月を保存できる', () => {
  let state = portfolio.newGame({ ...settings, mode: 'life', market: spec });
  const result = market.generateMarket(1, 60, market.optionsFor(state));
  state = portfolio.buy(state, result, order('c1', 2)).state;
  state = life.setPlan(state, [order('r_usd'), order('c1')]).state;
  for (let i = 0; i < 60; i++) {
    state = portfolio.advance(state, result);
    if (i === 1) {
      const sale = portfolio.sell(state, result, order('c1'));
      assert.ok(sale.ok);
      state = sale.state;
    }
    assert.deepEqual(store.validate(state), []);
  }
  assert.equal(state.month, 60);
  assert.ok(state.finished);
  assert.ok(state.trades.some(trade => trade.productId === 'r_usd' && trade.auto));
});

test('先生の商品を上限まで持って価格が上がっても両方のモードで保存できる', () => {
  const qty = config.CUSTOM_QTY_MAX;
  const maxPrice = config.CUSTOM_PRICE_MAX;
  assert.ok(qty <= config.MAX_QTY);
  assert.ok(qty * maxPrice <= config.MAX_MONEY);
  assert.ok(config.LIFE.PLAN_QTY_MAX * maxPrice <= config.MAX_MONEY);
  assert.ok(5 * qty * maxPrice < config.MAX_MONEY);
  const limitSpec = { ...replay, custom: Array.from({ length: 5 }, (_, i) => ({
    id: 'c' + (i + 1), name: '練習商品' + (i + 1),
    prices: custom.prices.map((_, month) => month <= config.HISTORY + 1 ? 1 : maxPrice)
  })) };
  for (const mode of ['invest', 'life']) {
    let state = portfolio.newGame({ ...settings, mode, market: limitSpec });
    const result = market.generateMarket(1, 60, market.optionsFor(state));
    for (const item of limitSpec.custom) {
      assert.equal(portfolio.maxBuy(state, result, item.id), qty);
      assert.equal(portfolio.buy(state, result, order(item.id, qty + 1)).error, 'qty');
      const bought = portfolio.buy(state, result, order(item.id, qty));
      assert.ok(bought.ok);
      state = bought.state;
      assert.equal(portfolio.buy(state, result, order(item.id)).error, 'qty');
    }
    if (mode === 'life') state = life.setPlan(state, [order('c1')]).state;
    state = portfolio.advance(state, result);
    assert.equal(state.month, 1);
    assert.deepEqual(store.validate(state), []);
    if (mode === 'life') assert.equal(state.life.ledger[0].plan[0].reason, 'limit');
    state = portfolio.advance(state, result);
    assert.equal(state.month, 2);
    assert.deepEqual(store.validate(state), []);
    if (mode === 'life') {
      const sale = portfolio.sell(state, result, order('c1', qty));
      assert.ok(sale.ok);
      assert.equal(sale.state.life.saleTax, Math.floor((maxPrice - 1) * qty / 5));
      assert.deepEqual(store.validate(sale.state), []);
    }
  }
});

test('人生設計で 3 円の商品を 8 円で売ると、利益 5 円に税金 1 円がかかる', () => {
  const taxSpec = { ...replay, custom: [{ ...custom, prices: custom.prices.map((_, i) => i <= config.HISTORY ? 3 : 8) }] };
  const state = portfolio.newGame({ ...settings, mode: 'life', market: taxSpec });
  const result = market.generateMarket(1, 60, market.optionsFor(state));
  const bought = portfolio.buy(state, result, order('c1'));
  assert.ok(bought.ok);
  const sale = portfolio.sell(portfolio.advance(bought.state, result), result, order('c1'));
  assert.ok(sale.ok);
  assert.equal(sale.state.trades.at(-1).tax, 1);
  assert.deepEqual(store.validate(sale.state), []);
});

for (const mode of ['invest', 'life']) {
  test('先生の商品 5 つを 60 か月売買して毎月保存できる: ' + mode, () => {
    const qty = config.CUSTOM_QTY_MAX;
    const maxPrice = config.CUSTOM_PRICE_MAX;
    const swingSpec = { ...replay, custom: Array.from({ length: 5 }, (_, i) => ({
      id: 'c' + (i + 1), name: '練習商品' + (i + 1),
      prices: custom.prices.map((_, month) => month % 2 === config.HISTORY % 2 ? 1 : maxPrice)
    })) };
    let state = portfolio.newGame({ ...settings, mode, market: swingSpec });
    const result = market.generateMarket(1, settings.months, market.optionsFor(state));
    const mem = new Map();
    const saved = store.create({ getItem: k => mem.get(k), setItem: (k, v) => mem.set(k, v) });
    for (let month = 0; month < settings.months; month++) {
      assert.equal(state.month, month);
      const buying = month % 2 === 0;
      for (const { id } of swingSpec.custom) {
        assert.equal(market.priceAt(result, id, month), buying ? 1 : maxPrice);
        const trade = buying ? portfolio.buy(state, result, order(id, qty))
          : portfolio.sell(state, result, order(id, qty));
        assert.ok(trade.ok, trade.error);
        assert.equal(trade.state.holdings[id]?.qty, buying ? qty : undefined);
        state = trade.state;
      }
      assert.deepEqual(store.validate(state), []);
      assert.equal(saved.save(state), true);
      const loaded = saved.load();
      assert.deepEqual(loaded, { state });
      state = portfolio.advance(loaded.state, result);
    }
    assert.equal(state.month, settings.months);
    assert.ok(state.finished);
    assert.deepEqual(store.validate(state), []);
    assert.equal(saved.save(state), true);
    assert.deepEqual(saved.load(), { state });

    const grossGain = settings.months / 2 * swingSpec.custom.length * qty * (maxPrice - 1);
    assert.ok(grossGain < config.MAX_MONEY);
    assert.ok(state.cash < config.MAX_MONEY);
    assert.ok(state.assetHistory.at(-1) < config.MAX_MONEY);
  });
}

test('保存した現金が上限をこえると読めず、旧上限の 1 兆円は読める', () => {
  const state = portfolio.newGame({ ...settings, market: spec });
  const overLimit = { ...state, cash: config.MAX_MONEY + 1 };
  const oldLimit = { ...state, cash: 1e12, assetHistory: [1e12] };
  const saved = store.create({ getItem: () => JSON.stringify(overLimit) });
  assert.deepEqual(store.validate(overLimit), ['cash']);
  assert.deepEqual(saved.load(), { broken: true });
  assert.deepEqual(store.create({ getItem: () => JSON.stringify(oldLimit) }).load(), { state: oldLimit });
});

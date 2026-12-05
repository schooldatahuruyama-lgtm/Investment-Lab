const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const config = require('../js/config.js');
const data = require('../js/data.js');
const life = require('../js/life.js');
const portfolio = require('../js/portfolio.js');
const market = require('../js/market.js');
const store = require('../js/store.js');
const room = require('../js/room.js');
const cloud = require('../js/cloud.js');
const session = require('../js/session.js');
const assess = require('../js/assess.js');

const deposit = 'd_teiki';
const stock = 's_mirai';
const order = (productId, qty) => ({ productId, qty, reasons: [data.REASONS[0].id] });
const prices = { history: 0, prices: { [deposit]: [1000, 2000, 3000], [stock]: [1000, 1400, 600] } };
const game = (options) => portfolio.newGame({ seed: 23, months: 12, cash: 100000, mode: 'saving', ...options });
const plan = (state, ...orders) => life.setPlan(state, orders).state;
const item = (productId, qty) => ({ productId, qty });

function storage() {
  const values = new Map();
  return { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
}

test('投資モードは実装前の JSON と同じ', () => {
  const seed = 314159;
  const marketData = market.generateMarket(seed, 12);
  let state = portfolio.newGame({ seed, months: 12, cash: 1000000 });
  state = portfolio.buy(state, marketData, order(deposit, 2)).state;
  state = room.advance(state, marketData, { products: { [stock]: true } });
  state = portfolio.sell(state, marketData, order(deposit, 1)).state;
  assert.equal(createHash('sha256').update(JSON.stringify(state)).digest('hex'),
    '988246c084e64022574fb9f10bdf7353c459fe19393733b961d9398b030e4156');
});

test('両モード・全くらし方・20 種で 60 か月の現金と借り入れが一致する', () => {
  for (const mode of ['saving', 'life']) {
    for (let seed = 0; seed < 20; seed++) {
      const marketData = market.generateMarket(seed, 60);
      const events = life.schedule(seed, 60, mode);
      for (const { id: style } of config.LIFE.STYLES) {
        for (const planned of [false, true]) {
          let state = game({ mode, seed, style, months: 60 });
          if (planned) state = plan(state, item(deposit, 10), item(stock, 5));
          for (let month = 1; month <= 60; month++) {
            const next = portfolio.advance(state, marketData);
            const row = next.life.ledger[month - 1];
            const pay = life.income(state, month, events);
            const spent = row.plan.reduce((sum, entry) => sum + (entry.bought ? entry.qty * entry.price : 0), 0);
            assert.equal(next.cash, state.cash + pay.net + (row.event?.amount || 0) -
              row.living - spent + row.borrowed - row.repaid);
            assert.equal(next.life.debt, state.life.debt + row.interest + row.borrowed - row.repaid);
            assert.ok(next.cash >= 0 && next.life.debt >= 0);
            assert.equal(next.assetHistory[month], portfolio.valuation(next, marketData).netWorth);
            state = next;
          }
          assert.deepEqual(store.validate(state), []);
        }
      }
    }
  }
});

test('借り入れに利子がつき、返済を積立より先に行う', () => {
  const events = Array(13).fill(null);
  events[1] = { id: 'jobloss', amount: 0 };
  const start = plan(game({ mode: 'life', style: 'high' }), item(deposit, 1));
  start.cash = 0;
  const first = life.step(start, prices, events);
  assert.equal(first.cash, 0);
  assert.equal(first.life.debt, 62700);
  assert.equal(first.assetHistory[1], -62700);
  assert.equal(first.life.ledger[0].plan[0].bought, false);
  const second = life.step(first, prices, events);
  assert.equal(second.life.ledger[1].interest, 784);
  assert.ok(second.life.debt > first.life.debt);
  assert.equal(second.trades.length, 0);
  events[4] = { id: 'gift', amount: 50000 };
  const third = life.step(second, prices, events);
  const fourth = life.step(third, prices, events);
  assert.equal(fourth.cash, 0);
  assert.equal(fourth.life.ledger[3].repaid, 62200);
  assert.ok(fourth.life.debt < third.life.debt);
  assert.equal(fourth.trades.length, 0);
  assert.equal(start.life.ledger.length, 0);
  assert.deepEqual(store.validate(fourth), []);
});

test('積立は新しい価格で順に買い、残高不足とルームの商品制限を記録する', () => {
  const start = game();
  const run = (first, second, allowed) => portfolio.advance(
    plan(start, item(deposit, first), item(stock, second)), prices, { allowed });
  const both = run(2, 3);
  assert.deepEqual(both.holdings, { [deposit]: { qty: 2, cost: 4000 }, [stock]: { qty: 3, cost: 4200 } });
  assert.deepEqual(both.trades[0], {
    no: 1, month: 1, side: 'buy', productId: deposit, qty: 2, price: 2000,
    reasons: ['plan'], note: '', reflection: '', auto: true
  });
  assert.deepEqual(run(50, 30).life.ledger[0].plan.map((entry) => entry.bought), [true, false]);
  assert.deepEqual(run(100, 100).life.ledger[0].plan.map((entry) => entry.bought), [false, false]);
  assert.deepEqual(run(100, 3).life.ledger[0].plan.map((entry) => entry.bought), [false, true]);
  assert.deepEqual(run(2, 3, [stock]).life.ledger[0].plan.map((entry) => entry.bought), [false, true]);
  assert.deepEqual(run(2, 3, []).holdings, {});
  assert.ok(portfolio.reasonCounts(both).every((reason) => reason.count === 0));
  assert.deepEqual(start.trades, []);
});

test('ルームの月進行は使える商品だけを積み立てる', () => {
  for (const mode of ['saving', 'life']) {
    const start = plan(game({ mode }), item(deposit, 2), item(stock, 3));
    const restricted = room.advance(start, prices, { products: { [stock]: true } });
    assert.deepEqual(restricted.holdings, { [stock]: { qty: 3, cost: 4200 } });
    assert.deepEqual(room.advance(start, prices, {}).holdings,
      { [deposit]: { qty: 2, cost: 4000 }, [stock]: { qty: 3, cost: 4200 } });
  }
});

test('できごとの再現性、金額、失業の回数と期間', () => {
  assert.deepEqual(life.schedule(12, 60, 'saving'), Array(61).fill(null));
  let sawJobloss = false;
  for (let seed = 0; seed < 20; seed++) {
    const events = life.schedule(seed, 60, 'life');
    assert.deepEqual(events, life.schedule(seed, 60, 'life'));
    assert.equal(events.length, 61);
    assert.equal(events[0], null);
    assert.ok(events.filter((event) => event?.id === 'jobloss').length <= 1);
    events.forEach((event, month) => {
      if (!event) return;
      const definition = config.LIFE.EVENTS.find(({ id }) => id === event.id);
      const range = definition.cost || definition.gain;
      if (range) {
        const amount = definition.cost ? -event.amount : event.amount;
        assert.ok(amount >= range[0] && amount <= range[1]);
        assert.ok(Number.isInteger(amount / 1000));
      } else {
        sawJobloss = true;
        assert.equal(event.amount, 0);
        assert.ok(events.slice(month + 1, month + 3).every((entry) => entry === null));
      }
    });
  }
  assert.equal(sawJobloss, true);
});

test('昇給、ボーナス、失業中の手取りと丸め', () => {
  const state = game({ mode: 'life', months: 60 });
  const events = Array(61).fill(null);
  events[5] = { id: 'jobloss', amount: 0 };
  assert.deepEqual(life.income(state, 12, events), {
    gross: 240000, tax: 18000, insurance: 34800, bonus: 240000, bonusTax: 18000, bonusInsurance: 34800, net: 374400
  });
  assert.deepEqual(life.income(state, 13, events), {
    gross: 247200, tax: 18500, insurance: 35800, bonus: 0, bonusTax: 0, bonusInsurance: 0, net: 192900
  });
  assert.deepEqual(life.income(state, 6, events), {
    gross: 144000, tax: 10800, insurance: 20900, bonus: 0, bonusTax: 0, bonusInsurance: 0, net: 112300
  });
  assert.equal(life.income(state, 8, events).gross, 240000);
});

test('売却税は部分売却の利益にかかり、損と同値と投資モードは引かれない', () => {
  for (const mode of ['invest', 'saving', 'life']) {
    for (const [price, expectedTax] of [[1501, 100], [1000, 0], [999, 0]]) {
      const marketData = { history: 0, prices: { [stock]: [1000, price] } };
      const bought = portfolio.buy(game({ mode }), marketData, order(stock, 3)).state;
      const before = portfolio.advance(bought, marketData);
      const after = portfolio.sell(before, marketData, order(stock, 1)).state;
      const trade = after.trades.at(-1);
      assert.deepEqual(after.holdings[stock], { qty: 2, cost: 2000 });
      if (mode === 'invest') {
        assert.equal('tax' in trade, false);
        assert.equal(after.cash, before.cash + price);
      } else {
        assert.equal(trade.tax, expectedTax);
        assert.equal(after.cash, before.cash + price - expectedTax);
        assert.equal(after.life.taxPaid, before.life.taxPaid);
        assert.equal(after.life.saleTax, expectedTax);
      }
    }
  }
});

test('売却税は取得代金の按分を丸めず、大きな金額にも対応する', () => {
  const state = game();
  state.holdings[stock] = { qty: 3, cost: 300001 };
  for (const [price, qty, tax] of [[100005, 1, 0], [100010, 1, 1], [100010, 3, 5], [99999, 1, 0]]) {
    const after = portfolio.sell(state, { history: 0, prices: { [stock]: [price] } }, order(stock, qty)).state;
    assert.equal(after.trades.at(-1).tax, tax);
    assert.deepEqual(after.holdings[stock], qty === 3 ? undefined : { qty: 2, cost: 200001 });
  }
  state.cash = 0;
  state.holdings[stock] = { qty: 1000000, cost: config.MAX_MONEY - 1000001 };
  const after = portfolio.sell(state, { history: 0, prices: { [stock]: [1000000] } },
    order(stock, 999999)).state;
  assert.equal(after.trades.at(-1).tax, 199999);
  assert.deepEqual(after.holdings[stock], { qty: 1, cost: 999999 });
});

test('計画は数量上限・実在商品・重複・件数を確認し、空配列でやめられる', () => {
  const state = game();
  assert.equal(life.style('missing'), null);
  const valid = [item(deposit, 1000), item(stock, 1)];
  const saved = life.setPlan(state, valid);
  assert.deepEqual(saved.state.life.plan, valid);
  assert.deepEqual(life.setPlan(saved.state, []).state.life.plan, []);
  assert.deepEqual(state.life.plan, []);
  for (const invalid of [null, [null], Array(1), [item('missing', 1)], [item(stock, 1), item(stock, 2)],
    ...[0, -1, 1.5, 1001, '5'].map((qty) => [item(deposit, qty)]),
    data.PRODUCTS.slice(0, 6).map(({ id }) => item(id, 1))]) {
    assert.equal(life.setPlan(state, invalid).ok, false);
  }
});

test('保存は家計の形、積立の理由と文を検証する', () => {
  const local = store.create(storage());
  for (const mode of ['saving', 'life']) {
    const state = portfolio.advance(plan(game({ mode }), item(deposit, 2)), prices);
    assert.deepEqual(store.validate(state), []);
    assert.equal(local.save(state), true);
    assert.deepEqual(local.load().state, state);
    for (const change of [
      (s) => { s.life.ledger = []; },
      (s) => { s.life.ledger[0].month = 2; },
      (s) => { s.life.ledger[0].living = 0.5; },
      (s) => { s.life.style = 'missing'; },
      (s) => { s.life.saleTax = -1; },
      (s) => { s.trades[0].note = '積立の文'; },
      (s) => { delete s.trades[0].auto; },
      (s) => { s.trades[0].tax = -1; },
      (s) => { s.mode = 'invest'; },
      (s) => { delete s.mode; }
    ]) {
      const broken = JSON.parse(JSON.stringify(state));
      change(broken);
      assert.notDeepEqual(store.validate(broken), []);
    }
  }
  const invest = game({ mode: 'invest' });
  assert.deepEqual(store.validate({ ...invest, mode: 'invest' }), []);
});

test('金額上限をこえる月の進行と売却は元の状態を保つ', () => {
  const state = game();
  state.cash = config.MAX_MONEY;
  assert.equal(portfolio.advance(state, prices), state);
  const bought = portfolio.buy(game(), prices, order(stock, 1)).state;
  bought.cash = config.MAX_MONEY;
  assert.deepEqual(portfolio.sell(bought, prices, order(stock, 1)), { ok: false, error: 'money' });
});

test('終わりの集計では売った分を手動と積立の数量比で引く', () => {
  const start = portfolio.buy(game(), prices, order(stock, 2)).state;
  const first = portfolio.advance(plan(start, item(stock, 2)), prices);
  const sold = portfolio.sell(first, prices, order(stock, 1)).state;
  assert.deepEqual(life.summary(sold, prices), {
    months: 1, income: 187200, living: 150000, events: 0, taxPaid: 18000, saleTax: 40,
    planSpent: 2800, planValue: 2100, debt: 0, netWorth: life.netWorth(sold, prices)
  });
  assert.equal(life.emergencyMonths(sold), 0.9);
});

test('モード付きルームに参加し、再参加では保存済みのくらし方を使う', async () => {
  const db = storage();
  const teacher = cloud.createMemory({ storage: db, authStorage: storage(), random: () => 0.1 });
  const student = cloud.createMemory({ storage: db, authStorage: storage(), random: () => 0.2 });
  const other = cloud.createMemory({ storage: db, authStorage: storage(), random: () => 0.3 });
  await teacher.signInTeacher('guide@example.invalid', 'abcdef');
  const settings = { name: '授業の練習', months: 12, cash: 100000, keep: '1m', now: 1000 };
  for (const [mode, random] of [['life', 0], ['saving', 0.5]]) {
    const created = await session.createRoom(teacher, { ...settings, mode, random: () => random });
    const options = { code: created.meta.code, no: 1, storage: storage(), now: 1000 };
    assert.equal(created.meta.mode, mode);
    const joined = await session.join(student, { ...options, style: 'low' });
    assert.equal(joined.state.mode, mode);
    assert.equal(joined.state.life.style, 'low');
    assert.deepEqual((await session.join(student, { ...options, style: 'high' })).state, joined.state);
    const newSeat = { ...options, no: 2, storage: storage() };
    await assert.rejects(session.join(student, { ...newSeat, style: 'missing' }), { code: 'invalid' });
    assert.equal(await teacher.get(room.paths.seat(created.room, 2)), null);
    assert.equal((await session.join(other, newSeat)).state.life.style, 'mid');
    const sync = session.createSync(student, { ...options, room: created.room, meta: created.meta });
    assert.equal((await sync.save(joined.state)).status, 'sent');
    assert.deepEqual((await session.join(student, { ...options, storage: storage(), style: 'high' })).state, joined.state);
    const mismatch = { ...joined.state, mode: mode === 'life' ? 'saving' : 'life' };
    assert.deepEqual(room.unpackState(room.packState(mismatch), created.meta), { broken: true });
    const path = room.paths.meta(created.room);
    await assert.rejects(teacher.set(path + '/mode', mismatch.mode), { code: 'permission' });
    await assert.rejects(teacher.set(path + '/mode', null), { code: 'permission' });
  }
  await assert.rejects(session.createRoom(teacher, { ...settings, mode: 'unknown' }), { code: 'invalid' });
  const normal = await session.createRoom(teacher, { ...settings, random: () => 0.8 });
  const joined = await session.join(student, { code: normal.meta.code, no: 1, storage: storage(), now: 1000,
    get style() { throw new Error('投資モードではくらし方を参照しない'); } });
  assert.equal(joined.state.life, undefined);
  await assert.rejects(teacher.set(room.paths.meta(normal.room) + '/mode', 'life'), { code: 'permission' });
  for (const mode of ['unknown', 'invest']) {
    const meta = { ...normal.meta, mode };
    await assert.rejects(teacher.set(room.paths.meta('AAAAAAAAAAAAAAAAAAAB'), meta), { code: 'permission' });
  }
  assert.ok(room.validateMeta({ ...normal.meta, mode: 'unknown' }).includes('mode'));
  assert.deepEqual(room.validateMeta({ ...normal.meta, mode: 'invest' }), []);
});

test('積立は知識の商品の種類に入り、判断力などから除く。借り入れがあればリスク管理は C', () => {
  let state = portfolio.advance(plan(game(), item(deposit, 2), item(stock, 1)), prices);
  state = portfolio.setReflection(state, 1, '値動きを見ました');
  state = portfolio.advance(state, prices);
  state.life.debt = 1000;
  const report = assess.evaluate(state, prices);
  const views = Object.fromEntries(report.views.map(({ id, ...view }) => [id, view]));
  assert.equal(views.knowledge.level, 'B');
  for (const id of ['analysis', 'judgement', 'reflection', 'risk']) assert.equal(views[id].level, 'C');
  assert.equal(views.risk.why, '借り入れがあります（1,000円）');
  assert.equal(report.reference.reflections, 0);
  assert.equal(report.reference.debt, 1000);
  assert.equal(report.reference.netWorth, life.netWorth(state, prices));
  assert.ok(assess.csvTrades([{ no: 1, state, market: prices }], {}).includes(data.AUTO_REASON.label));
});

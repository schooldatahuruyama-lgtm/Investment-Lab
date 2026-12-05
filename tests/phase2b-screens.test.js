const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../js/data.js');
const market = require('../js/market.js');
const portfolio = require('../js/portfolio.js');
const room = require('../js/room.js');
const app = require('../js/app.js')._test;
const teacher = require('../js/teacher.js')._test;

const months = 12;
const game = portfolio.newGame({ seed: 123, months, cash: 1000000 });
const [firstNews, secondNews, thirdNews] = data.NEWS.map((news) => news.id);

test('進めるボタンは進め方と上限と終了状態に従う', () => {
  for (const pace of ['teacher', 'auto', 'student']) {
    const meta = { pace, month: 4, months };
    const wait = pace === 'student' ? 'wait-limit' : 'wait-teacher';
    assert.equal(app.advanceControl({ month: 3 }, meta), pace === 'student' ? 'button' : wait);
    assert.equal(app.advanceControl({ month: 4 }, meta), wait);
    assert.equal(app.advanceControl({ month: months }, { ...meta, month: months }), wait);
    assert.equal(app.advanceControl({ month: months, finished: true }, meta), 'finished');
  }
  assert.equal(app.advanceControl(game, null), 'button');
});

test('先生の月にまとめて追いつき、同じ月や古い月には進めない', () => {
  const previous = { pace: 'teacher', month: 1, months };
  const next = { ...previous, month: 4 };
  const state = { ...game, month: 1 };
  const update = app.metaUpdate(state, previous, next, 1);
  assert.deepEqual(update, { count: 3, marketChanged: false, news: false, closeDialog: true });

  const prices = market.generateMarket(game.seed, months);
  const caughtUp = Array.from({ length: update.count }).reduce((s) => portfolio.advance(s, prices), state);
  assert.equal(app.metaUpdate(caughtUp, next, next, null).count, 0);
  assert.equal(app.metaUpdate(caughtUp, next, previous, null).count, 0);
  assert.equal(app.metaUpdate(state, previous, { ...next, pace: 'student' }, null).count, 0);
  assert.equal(app.metaUpdate(state, previous, { ...next, pace: 'auto' }, null).count, 3);
  const end = app.metaUpdate(caughtUp, next, { ...next, month: months }, null);
  assert.equal(end.count, months - caughtUp.month);
  assert.equal(end.closeDialog, false);
  const finished = Array.from({ length: end.count }).reduce((s) => portfolio.advance(s, prices), caughtUp);
  assert.equal(finished.finished, true);
  assert.deepEqual(app.metaUpdate(finished, next, next, null), {
    count: 0, marketChanged: false, news: false, closeDialog: false
  });
});

test('先生のニュースの知らせは今の月に新しい項目があるときだけ出す', () => {
  const meta = { pace: 'teacher', month: 2, months, forced: { 2: [firstNews] } };
  const past = { ...meta, forced: { ...meta.forced, 1: [secondNews] } };
  const current = { ...past, forced: { ...past.forced, 2: [firstNews, thirdNews] } };
  const state = { ...game, month: 2 };
  assert.deepEqual(app.metaUpdate(state, meta, past, 2), {
    count: 0, marketChanged: true, news: false, closeDialog: false
  });
  assert.deepEqual(app.metaUpdate(state, past, current, 2), {
    count: 0, marketChanged: true, news: true, closeDialog: false
  });
  const equivalent = { ...current, forced: { 1: { 0: secondNews }, 2: { 0: firstNews, 1: thirdNews } } };
  assert.deepEqual(app.metaUpdate(state, current, equivalent, 2), {
    count: 0, marketChanged: false, news: false, closeDialog: false
  });
  assert.equal(app.metaUpdate({ ...state, finished: true }, past, current, 2).news, false);
});

test('授業から出る文は、端末に保存できない未送信の記録があるときに変わる', () => {
  for (const memoryOnly of [false, true]) {
    for (const pending of [false, true]) {
      assert.equal(app.leaveMessage(memoryOnly, pending), memoryOnly && pending
        ? 'この端末に保存できていないため、まだ送っていない記録は消えます。授業から出ますか？'
        : '授業から出ますか？記録は残り、同じコードと番号でもどれます。');
    }
  }
});

test('商品の制限はマーケットに適用され、保有済みの商品は資産に残って売れる', () => {
  assert.deepEqual(app.marketProducts(null), data.PRODUCTS);
  assert.deepEqual(app.marketProducts({}), data.PRODUCTS);
  const meta = { products: { d_teiki: true } };
  assert.deepEqual(app.marketProducts(meta).map((product) => product.id), ['d_teiki']);
  const productId = 's_mirai';
  const prices = market.generateMarket(game.seed, months);
  const order = { productId, qty: 1, reasons: [data.REASONS[0].id] };
  const held = portfolio.buy(game, prices, order).state;
  assert.equal(room.allowed(meta, productId), false);
  assert.ok(portfolio.valuation(held, prices).items.some((item) => item.productId === productId));
  assert.equal(portfolio.sell(held, prices, order).ok, true);
});

test('ニュースの項目には全件を出し、乱数と先生による発生済みの項目を選べなくする', () => {
  const base = market.generateMarket(game.seed, months);
  const month = Array.from({ length: months }, (_, i) => i).find((i) => market.newsAt(base, i).length);
  const natural = market.newsAt(base, month);
  const forced = data.NEWS.find((tpl) => !natural.some((item) => item.id === tpl.id));
  const prices = market.generateMarket(game.seed, months, { forced: { [month]: [forced.id] } });
  const options = teacher.newsOptions(market.newsAt(prices, month));
  assert.equal(options.length, data.NEWS.length);
  assert.deepEqual(new Set(options.filter((option) => option.disabled).map((option) => option.value)),
    new Set([...natural.map((news) => news.id), forced.id]));
  const named = data.NEWS.find((tpl) => tpl.title[0].includes('{name}'));
  assert.equal(options.find((option) => option.value === named.id).text,
    named.category + '：' + named.title[0].replaceAll('{name}', '（ある会社）'));
});

test('先生の操作欄は進め方と最後の月と月ごとのニュース件数を反映する', () => {
  const meta = { pace: 'teacher', month: 3, months, forced: { 3: [firstNews, secondNews, thirdNews] } };
  assert.deepEqual(teacher.roomControls(meta), { student: false, finished: false, full: true });
  assert.deepEqual(teacher.roomControls({ ...meta, pace: 'auto', month: 4 }), { student: false, finished: false, full: false });
  assert.deepEqual(teacher.roomControls({ ...meta, month: months }), { student: false, finished: true, full: false });
  assert.deepEqual(teacher.roomControls({ ...meta, pace: 'student', month: months }), { student: true, finished: true, full: false });
});

test('ニュース操作の失敗の理由ごとに知らせを出す', () => {
  for (const [code, reason, expected] of [
    ['stale', undefined, '月が進んでいます。画面を見直してから、もう一度えらんでください。'],
    ['invalid', 'duplicate', 'このニュースは、今月すでに出ています。'],
    ['invalid', 'full', 'この月に出せるのは 3 件までです。'],
    ['invalid', 'finished', '最後の月なので、ニュースは出せません。'],
    ['network', undefined, '通信できません。'],
    ['permission', undefined, 'この操作は許可されていません。もう一度ログインしてください。']
  ]) {
    assert.equal(teacher.newsMessage({ code, reason }), expected);
  }
});

test('記録の月が市場より先なら先生・自動の授業で操作を止める', () => {
  for (const pace of ['teacher', 'auto', 'student']) {
    assert.equal(app.marketBehind({ month: 4 }, { pace, month: 3 }), pace !== 'student');
    assert.equal(app.marketBehind({ month: 4 }, { pace, month: 4 }), false);
  }
  assert.equal(app.marketBehind({ month: 4 }, null), false);
});

test('まとめて追いつくときは到着した月のニュースだけを知らせる', () => {
  const state = { ...game, month: 2 };
  const before = { pace: 'teacher', month: 2, months };
  const passed = { ...before, month: 4, forced: { 3: [firstNews] } };
  const landed = { ...passed, forced: { ...passed.forced, 4: [secondNews] } };
  assert.equal(app.metaUpdate(state, before, passed).news, false);
  const update = app.metaUpdate(state, before, landed);
  assert.equal(update.count, 2);
  assert.equal(update.news, true);
  assert.equal(app.metaUpdate({ ...state, month: 4 }, landed, landed).news, false);
});

test('通信の読み直しは5秒ごとに1回で、成功や授業終了で止まる', async () => {
  let needed = true;
  let online = false;
  let reads = 0;
  let failures = 0;
  const queued = new Map();
  let timerId = 0;
  const timers = {
    setTimeout(run, delay) {
      assert.equal(delay, 5000);
      queued.set(++timerId, run);
      return timerId;
    },
    clearTimeout(id) { queued.delete(id); }
  };
  const retry = app.metaRetry(async () => {
    reads++;
    if (!online) throw new Error('network');
    return { month: 4 };
  }, (meta) => {
    assert.equal(meta.month, 4);
    needed = false;
  }, () => { failures++; }, () => needed, timers);
  retry.schedule();
  retry.schedule();
  assert.equal(queued.size, 1);
  assert.equal(reads, 0);
  await queued.values().next().value();
  assert.equal(failures, 1);
  assert.equal(queued.size, 1);
  online = true;
  await queued.values().next().value();
  assert.equal(reads, 2);
  assert.equal(needed, false);
  assert.equal(queued.size, 0);
  needed = true;
  retry.schedule();
  retry.stop();
  await retry.run();
  assert.equal(reads, 2);
  assert.equal(queued.size, 0);
});

test('onlineの読み直しは予約を取り消し、授業を出た後に結果を使わない', async () => {
  let timer;
  let resolve;
  let reads = 0;
  const retry = app.metaRetry(() => {
    reads++;
    return new Promise((done) => { resolve = done; });
  }, () => assert.fail('授業を出た後に受け取った'), () => assert.fail('読み直しに失敗した'), () => true, {
    setTimeout(run) { timer = run; return 1; },
    clearTimeout() { timer = null; }
  });
  retry.schedule();
  assert.ok(timer);
  const pending = retry.run();
  assert.equal(timer, null);
  await retry.run();
  assert.equal(reads, 1);
  retry.stop();
  resolve({ month: 4 });
  await pending;
  assert.equal(timer, null);
});

test('先生のニュース選択は無効になったら最初の有効な項目に移る', () => {
  const options = [{ value: firstNews, disabled: true }, { value: secondNews }, { value: thirdNews }];
  assert.equal(teacher.newsSelection(options, firstNews), 1);
  assert.equal(teacher.newsSelection(options, thirdNews), 2);
  assert.equal(teacher.newsSelection(options.map((option) => ({ ...option, disabled: true })), firstNews), -1);
});

test('先生の月の表示は開始、1か月目、最後の月を共通の書き方で出す', () => {
  for (const [month, progress, timing] of [
    [0, '開始', '開始の月'],
    [1, '1か月目', '1か月目'],
    [36, '36か月目', '36か月目']
  ]) {
    assert.deepEqual(teacher.roomMonthText({ month, months: 36 }), {
      progress: progress + ' / 全 36 か月', timing: timing + 'に出して、次の月への値動きに効きます'
    });
  }
});

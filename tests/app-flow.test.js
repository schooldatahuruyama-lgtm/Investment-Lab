const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../js/config.js');
const marketLib = require('../js/market.js');
const portfolio = require('../js/portfolio.js');
const { tradeMarks, checkOrder, newsMonths, warnings, canStart, shouldSave, resetOutcome, fontUrls, joinInput, joinMessage, storageAction, storageRecordAction, syncNotice } = require('../js/app.js')._test;

const productId = 'd_teiki';
const market = marketLib.generateMarket(123, 12);
const price = marketLib.priceAt(market, productId, 0);
const newGame = (cash = price) => portfolio.newGame({ seed: 123, months: 12, cash });

test('フォントの URL は assets/fonts/ の woff2 だけを重複なく集める', () => {
  const font = 'assets/fonts/first.woff2';
  const otherFont = 'assets/fonts/second.woff2';
  const entries = [font, 'other/fonts/first.woff2', 'assets/fonts/first.woff', font, otherFont]
    .map((name) => ({ name }));
  assert.deepEqual(fontUrls(entries), [font, otherFont]);
  assert.deepEqual(fontUrls([]), []);
});

test('チャートの取引印は商品と月でまとめ、同じ月の売買は「両」にする', () => {
  const game = {
    trades: [
      { productId, month: 0, side: 'buy' },
      { productId, month: 0, side: 'buy' },
      { productId, month: 1, side: 'sell' },
      { productId, month: 0, side: 'sell' },
      { productId, month: 0, side: 'sell' },
      { productId: 's_mirai', month: 2, side: 'buy' }
    ]
  };
  assert.deepEqual(tradeMarks(game, productId), [
    { index: config.HISTORY, text: '両' }, { index: config.HISTORY + 1, text: '売' }
  ]);
});

test('買い注文は全角数字と現金ちょうどを受け、元の状態を変えない', () => {
  const game = newGame();
  const input = { side: 'buy', qtyText: '１', reasons: ['living'], note: '' };
  assert.deepEqual(checkOrder(input, game, market, productId), { ok: true, qty: 1, error: null });
  assert.equal(game.cash, price);
  assert.deepEqual(game.trades, []);
  assert.equal(checkOrder({ ...input, qtyText: '2' }, game, market, productId).error, 'cash');
});

test('数量、理由、くわしい理由の不備は確定前にわかる', () => {
  const game = newGame();
  const check = (overrides) => checkOrder({ side: 'buy', qtyText: '1', reasons: ['living'], note: '', ...overrides }, game, market, productId);
  for (const qtyText of ['', '0', '-1', '1.5', 'abc', '10000001']) {
    assert.deepEqual(check({ qtyText }), { ok: false, qty: null, error: 'qty' });
  }
  assert.equal(check({ reasons: [] }).error, 'reason');
  assert.equal(check({ reasons: ['unknown'] }).error, 'reason');
  assert.equal(check({ reasons: ['other'], note: '  ' }).error, 'note');
  assert.equal(check({ reasons: ['other'], note: 'あ'.repeat(config.NOTE_MAX + 1) }).error, 'note');
  assert.equal(check({ reasons: ['other'], note: 'あ'.repeat(config.NOTE_MAX) }).ok, true);
});

test('売り注文は保有数で制限し、終了後は確定できない', () => {
  const game = newGame();
  const input = { side: 'sell', qtyText: '1', reasons: ['living'], note: '' };
  assert.equal(checkOrder(input, game, market, productId).error, 'holding');
  const held = portfolio.buy(game, market, { productId, qty: 1, reasons: input.reasons }).state;
  assert.equal(checkOrder(input, held, market, productId).ok, true);
  assert.equal(checkOrder({ ...input, qtyText: '2' }, held, market, productId).error, 'holding');
  assert.equal(checkOrder(input, { ...held, finished: true }, market, productId).error, 'finished');
  assert.equal(checkOrder(input, held, 'unknown').error, 'product');
});

test('ニュースの月を今月から新しい順で並べ、開始前の下限を守る', () => {
  assert.deepEqual(newsMonths({ month: 9 }, 4), [9, 8, 7, 6, 5, 4]);
  assert.deepEqual(newsMonths({ month: 2 }, 0), [2, 1, 0]);
  assert.deepEqual(newsMonths({ month: 0 }, -6), [0, -1, -2, -3, -4, -5, -6]);
  assert.equal(newsMonths({ month: 2 }, -100).at(-1), -config.HISTORY);
});

test('集中と現金の警告は境界を越えたときだけ出す', () => {
  const value = { maxShare: config.CONCENTRATION_WARN, maxProductId: productId, cashShare: 0.05 };
  assert.deepEqual(warnings(value), []);
  assert.match(warnings({ ...value, maxShare: 0.61 })[0], /61%.*定期預金/);
  assert.match(warnings({ ...value, cashShare: 0.049 })[0], /現金がほとんどありません/);
  assert.equal(warnings({ ...value, maxShare: 0.99, cashShare: 0.01 }).length, 2);
});

test('こわれた記録があるときは削除を試すまで開始できない', () => {
  assert.equal(canStart(true, false), false);
  assert.equal(canStart(false, false), true);
  assert.equal(shouldSave(false), true);
});

test('こわれた記録を削除できなくても開始でき、そのページでは保存しない', () => {
  assert.equal(canStart(true, true), true);
  assert.equal(shouldSave(true), false);
});

test('やり直しで保存済みの記録を削除できなければ、今のゲームを続ける', () => {
  assert.equal(resetOutcome({ cleared: false, storageWorking: true }), 'stay');
  assert.equal(resetOutcome({ cleared: true, storageWorking: true }), 'setup');
});

test('保存できない状態でも、やり直して開始画面に進める', () => {
  assert.equal(resetOutcome({ cleared: false, storageWorking: false }), 'setup');
  assert.equal(resetOutcome({ cleared: true, storageWorking: false }), 'setup');
});

test('参加コードと出席番号の入力を正規化して確かめる', () => {
  assert.deepEqual(joinInput(' ｋ７ｍ－４ｑｘ ', ' ０７ '), { code: 'K7M4QX', no: 7 });
  assert.deepEqual(joinInput('K7M4QX', '99'), { code: 'K7M4QX', no: 99 });
  for (const code of ['', 'ABC', 'IO0123']) {
    assert.deepEqual(joinInput(code, '12'), { error: 'code' });
  }
  for (const no of ['', '0', '100', '-1', '8.5', '1e1']) {
    assert.deepEqual(joinInput('K7M4QX', no), { error: 'no' });
  }
});

test('参加時のエラーを生徒に伝える文に変える', () => {
  assert.equal(joinMessage('code'), '参加コードが見つかりません。先生の画面のコードをたしかめてください。');
  assert.equal(joinMessage('no'), '出席番号は 1 から 99 の数字で入れてください。');
  assert.equal(joinMessage('taken'), 'この番号は、ほかの端末で使われています。番号をたしかめて、合っていたら先生に伝えてください。');
  assert.equal(joinMessage('closed'), 'この授業ルームは、もう使えません。');
  assert.equal(joinMessage('broken'), 'この番号の記録が読めません。先生に伝えてください。');
  assert.equal(joinMessage('network'), '通信できません。つながってから、もう一度ためしてください。');
});

test('別のタブの変更は参加中のルームと番号に応じて扱う', () => {
  const current = { room: 'R', no: 12 };
  const currentKey = 'investlab.room.current.v1';
  assert.equal(storageAction({ key: 'investlab.room.R.12.v1', newValue: '{}' }, current), 'reload');
  for (const key of ['investlab.room.S.12.v1', 'investlab.room.R.13.v1', 'investlab.v1']) {
    assert.equal(storageAction({ key, newValue: '{}' }, current), 'ignore');
  }
  assert.equal(storageAction({ key: currentKey, newValue: JSON.stringify(current) }, current), 'ignore');
  for (const newValue of [null, '{}', '{', '{"room":"S","no":12}', '{"room":"R","no":13}']) {
    assert.equal(storageAction({ key: currentKey, newValue }, current), 'left');
  }
  assert.equal(storageAction({ key: currentKey, newValue: null }, null), 'ignore');
});

test('送信の印だけ変わったら知らせの帯だけを更新する', () => {
  const state = { month: 1, trades: [] };
  assert.equal(storageRecordAction({ state: { ...state }, pending: false }, state), 'status');
  assert.equal(storageRecordAction({ state: { ...state }, pending: true }, state), 'status');
  assert.equal(storageRecordAction({ state: { ...state, month: 2 }, pending: true }, state), 'reload');
  assert.equal(storageRecordAction(null, state), 'ignore');
});

test('送信状態と端末への保存可否に応じて知らせを出す', () => {
  for (const [status, saved, memory] of [
    ['sent', null, null],
    ['pending', '通信できません。記録はこの端末に保存しています。つながったら送ります。',
      '通信できず、この端末にも保存できません。この画面を閉じると、送っていない記録が消えます。つながるまで、この画面を開いたままにしてください。'],
    ['toobig', '記録が大きくなり、先生に送れなくなりました。記録はこの端末に残っています。先生に伝えてください。',
      '記録が大きくなり、先生に送れなくなりました。この端末にも保存できません。先生に伝えてください。'],
    ['lost', '先生が席を空けました。もう一度、参加してください。',
      '先生が席を空けました。もう一度、参加してください。']
  ]) {
    assert.equal(syncNotice({ status, memoryOnly: false }), saved);
    assert.equal(syncNotice({ status, memoryOnly: true }), memory);
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/assess.js');
const D = require('../js/data.js');
const MK = require('../js/market.js');
const P = require('../js/portfolio.js');

function state(overrides = {}) {
  return { ...P.newGame({ seed: 1, months: 12, cash: 100 }), month: 5, ...overrides };
}

function trade(overrides = {}) {
  return {
    no: 1, month: 4, productId: 's_mirai', side: 'buy', qty: 1, price: 1,
    reasons: ['growth'], note: '', reflection: '', ...overrides
  };
}

function market() {
  return {
    history: 0, months: 12, news: [],
    prices: Object.fromEntries(D.PRODUCTS.map((product) => [product.id, Array(13).fill(1)]))
  };
}

function evaluation(id, overrides, prices = market()) {
  return A.evaluate(state(overrides), prices).views.find((view) => view.id === id);
}

function holdings(quantities) {
  return Object.fromEntries(Object.entries(quantities).map(([id, qty]) => [id, { qty, cost: qty }]));
}

test('取引前は全観点 C で根拠がある', () => {
  for (const [tutorialDone, tutorial] of [[false, 'まだ'], [true, '終えたか、とばした']]) {
    const result = A.evaluate(state({ tutorialDone }), market());
    assert.deepEqual(result.views.map((view) => view.id), A.VIEWS.map((view) => view.id));
    assert.ok(result.views.every((view) => view.level === 'C' && view.why));
    assert.equal(result.views.find((view) => view.id === 'knowledge').why, 'まだ取引がありません（チュートリアル: ' + tutorial + '）');
    assert.deepEqual(result.reference, { total: 100, returnPct: 0, trades: 0, reflections: 0 });
  }
});

test('金融知識は売買した商品の種類の数で判定する', () => {
  const trades = ['s_mirai', 's_aozora', 'd_teiki', 'b_kokusai'].map((productId) => trade({ productId }));
  for (const [tutorialDone, tutorial] of [[false, 'まだ'], [true, '終えたか、とばした']]) {
    for (const [length, types, expected] of [[2, 1, 'C'], [3, 2, 'B'], [4, 3, 'A']]) {
      const view = evaluation('knowledge', { trades: trades.slice(0, length), tutorialDone });
      assert.equal(view.level, expected);
      assert.equal(view.why, '売買した商品の種類: ' + types + ' 種類（チュートリアル: ' + tutorial + '）');
    }
  }
});

test('情報分析は関連ニュースのある取引を期間内で数える', () => {
  const prices = MK.generateMarket(1, 12, { forced: { 2: ['tech_new'] } });
  prices.news = prices.news.map((items) => items.filter((item) => item.forced));
  assert.equal(MK.newsAt(prices, 2)[0].id, 'tech_new');
  const hit = trade({ reasons: ['news'] });
  const misses = [trade({ ...hit, month: 5 }), trade({ ...hit, productId: 'd_teiki' }), trade()];
  assert.equal(evaluation('analysis', { trades: misses }, prices).level, 'C');
  assert.equal(evaluation('analysis', { trades: [...misses, hit] }, prices).level, 'B');
  assert.equal(evaluation('analysis', { trades: [...misses, hit, { ...hit, month: 2 }] }, prices).level, 'A');
  assert.match(evaluation('analysis', { trades: [trade()] }, prices).why, /まだありません/);
});

test('判断力は文を書いた割合、取引数、理由の種類で判定する', () => {
  const noted = trade({ reasons: ['growth', 'cheap', 'living'], note: '理由を書いた' });
  const blank = trade({ note: ' \t' });
  for (const [trades, expected] of [
    [[blank], 'C'], [[trade({ reasons: ['growth', 'cheap'] })], 'B'],
    [[noted], 'B'], [[noted, blank], 'A'], [[noted, blank, blank], 'B'],
    [[{ ...noted, reasons: ['growth', 'cheap'] }, blank], 'B']
  ]) assert.equal(evaluation('judgement', { trades }).level, expected);
});

test('分散投資は保有数と最大の商品の比率を使う', () => {
  for (const [stock, fund, bond, expected] of [
    [40, 20, 20, 'A'], [41, 20, 20, 'B'], [40, 20, 0, 'B'],
    [60, 20, 0, 'B'], [61, 20, 0, 'C'], [40, 0, 0, 'C'], [0, 0, 0, 'C']
  ]) {
    const items = { s_mirai: stock, f_world: fund, b_kokusai: bond };
    Object.keys(items).forEach((id) => { if (!items[id]) delete items[id]; });
    const result = evaluation('diversify', { cash: 100 - stock - fund - bond, holdings: holdings(items) });
    assert.equal(result.level, expected);
  }
});

test('リスク管理は安全資産とリスク 5 の割合を判定する', () => {
  for (const [safe, hot, expected] of [
    [20, 30, 'A'], [19, 30, 'B'], [20, 31, 'B'],
    [10, 50, 'B'], [9, 50, 'C'], [10, 51, 'C']
  ]) {
    const result = evaluation('risk', { cash: safe - 4, trades: [trade()], holdings: holdings({
      s_mirai: 100 - safe - hot, c_picoin: hot, d_teiki: 2, b_kokusai: 2
    }) });
    assert.equal(result.level, expected);
  }
  assert.match(evaluation('risk', { cash: 0, trades: [trade()] }).why, /0%.*0%/);
  assert.equal(evaluation('risk', { cash: 0, trades: [trade()] }).level, 'C');
});

test('振り返りは過去の取引だけを判定し、空白を数えない', () => {
  const done = trade({ reflection: 'ふり返った' });
  const blank = trade({ reflection: '　\t' });
  const current = { ...done, month: 5 };
  for (const [trades, expected] of [
    [[current], 'C'], [[blank, current], 'C'], [[done, blank, current], 'B'],
    [[done, done, blank, blank], 'A'], [[done, done, blank, blank, blank], 'B']
  ]) assert.equal(evaluation('reflection', { trades }).level, expected);
  assert.match(evaluation('reflection', { trades: [current] }).why, /まだありません/);
});

test('同じ割合の保有と同じ取引は価格と増減が変わっても段階が同じ', () => {
  const markets = [1, 2].map((seed) => MK.generateMarket(seed, 12));
  const [first, second] = markets.map((prices) => MK.priceAt(prices, 's_mirai', 5));
  assert.notEqual(first, second);
  const trades = [trade({ note: '理由', reflection: 'ふり返り' })];
  const results = markets.map((prices, i) => A.evaluate(state({
    seed: i + 1, holdings: holdings({ s_mirai: 1 }), cash: 0, startCash: (first + second) / 2, trades
  }), prices));
  assert.ok(results[0].reference.returnPct * results[1].reference.returnPct < 0);
  assert.deepEqual(results[0].views, results[1].views);
});

test('保存した段階とメモを案に重ねる', () => {
  const suggestion = A.evaluate(state(), market());
  assert.ok(A.merge(suggestion).views.every((view) => view.level === view.suggested && !view.edited && !view.memo));
  const long = 'あ'.repeat(201);
  const result = A.merge(suggestion, {
    views: {
      knowledge: { level: 'C', memo: 123 }, analysis: { level: 'A', memo: long },
      judgement: { level: 'D' }, unknown: { level: 'A' }
    },
    comment: long
  });
  assert.equal(result.views.length, 6);
  assert.deepEqual(result.views.slice(0, 3).map(({ level, suggested, edited, memo }) =>
    [level, suggested, edited, memo]), [
    ['C', 'C', false, ''], ['A', 'C', true, long.slice(0, 200)], ['C', 'C', false, '']
  ]);
  assert.equal(result.comment.length, 200);
  assert.equal(A.merge(suggestion, { comment: 123 }).comment, '');
});

test('案と異なる段階と空白を除いたメモだけを保存する', () => {
  const suggestion = A.evaluate(state(), market());
  const pack = (views, comment = '') => A.pack(views, comment, suggestion, 123);
  assert.deepEqual(pack({ knowledge: { level: 'C' }, analysis: { level: 'A' }, risk: { memo: ' メモ ' } }, ' 全体 '),
    { views: { analysis: { level: 'A' }, risk: { memo: 'メモ' } }, comment: '全体', updatedAt: 123 });
  assert.equal(pack({ knowledge: { level: 'C', memo: ' ' } }), null);
  for (const input of [{ knowledge: { memo: 'あ'.repeat(201) } }, { knowledge: { level: 'D' } }, { unknown: {} }]) {
    assert.deepEqual(pack(input), { error: 'invalid' });
  }
  assert.deepEqual(pack({}, 'あ'.repeat(201)), { error: 'invalid' });
});

function entry(no, record, prices = market(), saved) {
  return { no, state: record, market: prices, evaluation: A.merge(A.evaluate(record, prices), saved) };
}

test('クラスは段階と理由の件数、各人の保有割合の平均を返す', () => {
  const empty = A.classSummary([]);
  assert.equal(empty.count, 0);
  assert.ok(empty.holdings.every((holding) => holding.share === 0));
  const cash = entry(1, state());
  assert.equal(A.classSummary([cash]).holdings.find((holding) => holding.type === 'cash').share, 1);
  const stock = entry(2, state({ cash: 0, holdings: holdings({ s_mirai: 200 }), trades: [trade()] }));
  const mix = entry(3, state({ cash: 20, holdings: holdings({ s_mirai: 20 }), trades: [trade()] }),
    market(), { views: { knowledge: { level: 'A' } } });
  const summary = A.classSummary([cash, stock, mix]);
  assert.equal(summary.count, 3);
  assert.equal(summary.trades, 2);
  assert.ok(summary.levels.every(({ A, B, C }) => A + B + C === 3));
  assert.equal(summary.levels[0].A, 1);
  assert.equal(summary.reasons[0].count, 2);
  assert.equal(summary.holdings.find((holding) => holding.type === 'stock').share, 0.5);
  assert.equal(summary.holdings.find((holding) => holding.type === 'cash').share, 0.5);
});

test('CSV セルは日本語と絵文字を保ち、引用と数式化を処理する', () => {
  assert.equal(A.csvCell('日本語🙂,"\n次の行'), '"日本語🙂,""\n次の行"');
  for (const value of ['=1+1', '+1', '-1', '@x', '\t先頭']) assert.equal(A.csvCell(value), "'" + value);
  for (const value of ['\r先頭', '\n先頭']) assert.equal(A.csvCell(value), '"' + "'" + value + '"');
  assert.equal(A.csvCell(-1), '-1');
  assert.equal(A.csvCell(-1.24), '-1.2');
  assert.equal(A.csvCell(null), '');
  assert.equal(A.csvCell(undefined), '');
});

test('CSV は生徒と取引を番号順にし、取引がない生徒も生徒一覧に含める', () => {
  const list = [
    entry(9, state({ trades: [trade({ no: 2, side: 'sell', price: 2 }), trade({ no: 1, note: '=1+1' })] })),
    entry(2, state()),
    entry(3, state({ trades: [trade({ reasons: ['growth', 'cheap'], reflection: '日本語🙂' })] }))
  ];
  const meta = { code: 'AAAAAA' };
  const students = A.csvStudents(list, meta);
  const trades = A.csvTrades(list, meta);
  for (const csv of [students, trades]) {
    assert.ok(csv.startsWith('\uFEFF出席番号,'));
    assert.ok(csv.endsWith('\r\n'));
    assert.doesNotMatch(csv, /(?<!\r)\n/);
  }
  assert.deepEqual(students.split('\r\n').slice(1, -1).map((row) => row.split(',')[0]), ['2', '3', '9']);
  assert.deepEqual(trades.split('\r\n').slice(1, -1).map((row) => row.split(',').slice(0, 3)), [
    ['3', '4', '買った'], ['9', '4', '買った'], ['9', '4', '売った']
  ]);
  assert.match(trades, /企業の成長が期待できる／価格が割安だと考えた.*日本語🙂/);
  assert.match(trades, /,'=1\+1,/);
  assert.match(trades, /,-50,/);
  assert.equal(A.csvName(meta, 'students', new Date(2026, 0, 2, 0, 30)), 'investlab_AAAAAA_students_20260102.csv');
  assert.equal(A.csvName(meta, 'trades', new Date(2026, 0, 2, 23, 30)), 'investlab_AAAAAA_trades_20260102.csv');
});

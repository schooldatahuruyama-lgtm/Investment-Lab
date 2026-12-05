// ルームの入力と記録の確認
const test = require('node:test');
const assert = require('node:assert/strict');
const room = require('../js/room.js');
const market = require('../js/market.js');
const { NEWS, PRODUCTS } = require('../js/data.js');

const meta = room.newMeta({
  owner: 'teacher-test', name: ' 練習 ', code: 'K7M4QX', seed: 42,
  months: 12, cash: 100000, pace: 'student', now: 1, keepUntil: 2
});

test('参加コードとルーム ID を渡された乱数で作る', () => {
  let index = 0;
  const count = room.CODE_CHARS.length;
  const codes = Array.from({ length: Math.ceil(count / 6) }, () =>
    room.makeCode(() => ((index++ % count) + 0.5) / count));
  assert.ok(codes.every(code => code.length === 6));
  assert.equal(codes.join('').slice(0, count), 'ABCDEFGHJKMNPQRSTUVWXYZ23456789');
  assert.match(room.makeRoomId(() => 0.999), /^[A-Za-z0-9]{20}$/);
});

test('コードと出席番号の表記ゆれを受け、範囲外の入力を断る', () => {
  for (const code of ['ｋ７ｍ４ｑｘ', 'k7m-4qx', ' K7M4QX ']) assert.equal(room.normalizeCode(code), 'K7M4QX');
  for (const code of ['K7M4Q', 'K7M4QO', 'K7M4QXX', '', 'ſ7M4QX', null]) assert.equal(room.normalizeCode(code), null);
  assert.equal(room.parseSeatNo(' ０１ '), 1);
  assert.equal(room.parseSeatNo('９９'), 99);
  for (const seat of ['0', '100', '1.5', '', '-1', '1e1', '1 2']) assert.equal(room.parseSeatNo(seat), null);
});

test('メタデータの初期値と入力の検査', () => {
  assert.equal(meta.name, '練習');
  assert.equal(meta.month, 0);
  assert.equal(meta.createdAt, 1);
  assert.equal(meta.expiresAt, 2);
  assert.deepEqual(room.validateMeta({ ...meta, products: { s_mirai: true } }), []);
  for (const [key, value] of [
    ['name', '　 '], ['name', ' 練習'], ['name', '練習 '], ['name', 'あ'.repeat(31)], ['seed', -1], ['seed', 0.5], ['code', 'K7M4QO'],
    ['months', 13], ['cash', 0], ['pace', 'other'], ['month', 13], ['month', 0.5],
    ['createdAt', -1], ['createdAt', 0.5], ['expiresAt', -1], ['expiresAt', 0.5],
    ['products', { x_unknown: true }], ['products', { s_mirai: false }], ['products', ['s_mirai']], ['products', []]
  ]) assert.ok(room.validateMeta({ ...meta, [key]: value }).includes(key));
});

test('使える商品を商品一覧の順で返す', () => {
  const ids = PRODUCTS.map(product => product.id);
  assert.deepEqual(room.productIds(meta), ids);
  assert.deepEqual(room.productIds({ ...meta, products: {} }), ids);
  assert.deepEqual(room.productIds({ ...meta, products: { g_gold: true, s_mirai: true } }), ['s_mirai', 'g_gold']);
});

test('状態を往復でき、違うルームや壊れた状態を断る', () => {
  const state = room.newState(meta);
  const pack = state => room.packState(state, 10);
  assert.deepEqual(room.unpackState(pack(state), meta), { state });
  for (const record of [
    pack({ ...state, seed: 43 }), pack({ ...state, startCash: 1000000 }), pack({ ...state, months: 36 }),
    pack({ ...state, month: 13 }), pack({ ...state, trades: null }), { state: '}' }, { state }, null
  ]) assert.deepEqual(room.unpackState(record, meta), { broken: true });
});

test('進み具合は月、取引数、ふり返り数の順で比べる', () => {
  const local = room.summarize({ month: 1, trades: [{ reflection: '' }, { reflection: '記録' }] }, 1);
  assert.deepEqual(local, { month: 1, trades: 2, reflections: 1, updatedAt: 1 });
  assert.equal(room.newer(local, null), 'local');
  assert.equal(room.newer(null, local), 'remote');
  assert.equal(room.newer(null, null), 'local');
  assert.equal(room.newer(local, { ...local, updatedAt: 3 }), 'local');
  for (const remote of [
    { month: 2, trades: 0, reflections: 0 },
    { month: 1, trades: 3, reflections: 0 },
    { month: 1, trades: 2, reflections: 2 }
  ]) {
    assert.equal(room.newer(local, remote), 'remote');
    assert.equal(room.newer(remote, local), 'local');
  }
});

test('ルームと出席番号ごとに保存場所を分ける', () => {
  const p = room.paths;
  assert.deepEqual([
    p.code('X'), p.meta('R'), p.seat('R', 1), p.seats('R'), p.student('R', 1),
    p.summary('R', 1), p.summaries('R'), p.teacherRoom('T', 'R'), p.teacherRooms('T'), p.room('R'),
    room.storeKey('R', 1), room.storeKey('R', 2)
  ], [
    'codes/X', 'rooms/R/meta', 'rooms/R/seats/1', 'rooms/R/seats', 'rooms/R/students/1',
    'rooms/R/summary/1', 'rooms/R/summary', 'teacherRooms/T/R', 'teacherRooms/T', 'rooms/R',
    'investlab.room.R.1.v1', 'investlab.room.R.2.v1'
  ]);
});

test('端末とサーバーの記録を未送信の変更と同期時刻で選ぶ', () => {
  const state = room.newState(meta);
  const local = { state, pending: true, syncedAt: 1 };
  const remote = { state, updatedAt: 2 };
  assert.equal(room.choose(local, null), 'local');
  assert.equal(room.choose(null, remote), 'remote');
  assert.equal(room.choose({ ...local, pending: false, state: { ...state, month: 1 } }, remote), 'remote');
  assert.equal(room.choose(local, { ...remote, updatedAt: 1 }), 'local');
  assert.equal(room.choose(local, remote), 'remote');
  assert.equal(room.choose({ ...local, state: { ...state, month: 1 } }, remote), 'local');
  assert.equal(room.choose(local, { ...remote, state: { ...state, month: 1 } }), 'remote');
});

test('先生のニュースの月、連番、id、重複、件数を検査する', () => {
  for (const forced of [[], [['rate_up'], null, ['rate_down']], { 0: ['rate_up'] }, { 11: { 0: 'rate_up', 1: 'rate_down' } }]) {
    assert.deepEqual(room.validateMeta({ ...meta, forced }), []);
  }
  for (const forced of [null, { 12: ['rate_up'] }, { '-1': ['rate_up'] }, { '01': ['rate_up'] },
    { 0: [] }, { 0: { 1: 'rate_up' } }, { 0: ['unknown'] }, { 0: ['rate_up', 'rate_up'] },
    { 0: ['rate_up', 'rate_down', 'recession', 'unknown'] }, { 0: Array(2).fill('rate_up', 1) }]) {
    assert.deepEqual(room.validateMeta({ ...meta, forced }), ['forced']);
  }
});

test('当月の先生のニュースを追加し、終了、知らない id、重複、上限を区別する', () => {
  const market = require('../js/market.js');
  const { NEWS } = require('../js/data.js');
  const generate = current => market.generateMarket(current.seed, current.months, room.marketOptions(current));
  const base = generate(meta);
  const month = base.news.findIndex((items, i) => i >= base.history && items.length) - base.history;
  const current = { ...meta, month };
  const original = market.newsAt(base, month);
  const ids = NEWS.filter(tpl => !original.some(item => item.id === tpl.id)).map(tpl => tpl.id);
  assert.deepEqual(room.addForced({ ...meta, month: meta.months }, ids[0], base), { ok: false, reason: 'finished' });
  assert.deepEqual(room.addForced(current, 'unknown', base), { ok: false, reason: 'unknown' });
  assert.deepEqual(room.addForced(current, original[0].id, base), { ok: false, reason: 'duplicate' });
  const first = room.addForced(current, ids[0], base);
  assert.deepEqual(first, { ok: true, forced: { [month]: [ids[0]] } });
  assert.equal(current.forced, undefined);
  const full = { ...current, forced: { [month]: ids.slice(0, room.MAX_FORCED) } };
  const fullMarket = generate(full);
  assert.deepEqual(room.addForced(full, ids[0], fullMarket), { ok: false, reason: 'duplicate' });
  assert.deepEqual(room.addForced(full, ids[3], fullMarket), { ok: false, reason: 'full' });
});

test('進め方に応じて追いつく回数と生徒の月送りを決める', () => {
  for (const pace of ['teacher', 'auto', 'student']) {
    const current = { ...meta, pace, month: 4 };
    for (const [month, finished] of [[2, false], [4, false], [5, false], [2, true]]) {
      assert.equal(room.catchUp({ month, finished }, current), pace !== 'student' && !finished && month === 2 ? 2 : 0);
      assert.equal(room.canAdvance({ month, finished }, current), pace === 'student' && !finished && month === 2);
    }
  }
  assert.equal(room.catchUp({ month: 11 }, { ...meta, pace: 'auto', month: 13 }), 1);
});

test('新しいルームの開始月と使える商品を決める', () => {
  const options = { ...meta, now: 1, keepUntil: 2, month: undefined };
  for (const pace of ['teacher', 'auto', 'student']) {
    assert.equal(room.newMeta({ ...options, pace }).month, 0);
    assert.equal(room.newMeta({ ...options, pace, month: 2 }).month, 2);
    for (const month of [-1, 1.5, 13, '2']) assert.equal(room.newMeta({ ...options, pace, month }).month, 0);
  }
  assert.equal(room.allowed(meta, 's_mirai'), true);
  assert.equal(room.allowed(meta, 'unknown'), false);
  assert.equal(room.allowed({ ...meta, products: { d_teiki: true } }, 's_mirai'), false);
});

test('月の配列で受け取った先生のニュースを object にして返す', () => {
  const current = { ...meta, month: 1, forced: [['rate_up'], null, ['rate_down']] };
  const currentMarket = market.generateMarket(current.seed, current.months, room.marketOptions(current));
  const id = NEWS.find(tpl => !market.newsAt(currentMarket, 1).some(item => item.id === tpl.id)).id;
  assert.deepEqual(room.addForced(current, id, currentMarket), {
    ok: true, forced: { 0: ['rate_up'], 1: [id], 2: ['rate_down'] }
  });
});

test('端末のメタデータは月か先生のニュースが進んだときだけ採用する', () => {
  const [first, second, third] = NEWS.map((news) => news.id);
  const current = { ...meta, pace: 'teacher', month: 2, forced: { 1: [first], 2: [second] } };
  const later = { ...current, month: 3 };
  const added = { ...current, forced: [null, { 0: first }, [second, third]] };
  const same = { ...current, forced: [null, [first], { 0: second }] };
  assert.equal(room.newerMeta(current, later), later);
  assert.equal(room.newerMeta(current, added), added);
  assert.equal(room.newerMeta(current, same), current);
  assert.equal(room.newerMeta(current, { ...added, month: 1 }), current);
  assert.equal(room.newerMeta(current, { ...added, forced: { 2: [second, third] } }), current);
  assert.equal(room.newerMeta(current, { ...added, forced: { 1: [first], 2: [first, third] } }), current);
  for (const fields of [{ code: 'AAAAAA' }, { seed: 1 }, { months: 36 }, { cash: 1 }]) {
    assert.equal(room.newerMeta(current, { ...later, ...fields }), current);
  }
});

test('自動進行はしめきりに 1 か月だけ進め、最後の月で止まる', () => {
  const options = { running: true, deadline: 120000, now: 120000, month: 4, months: 12, minutes: 2 };
  const stopped = { advance: false, deadline: null, running: false };
  for (const overrides of [
    { running: false }, { month: 12 }, { now: NaN }, { now: '120000' },
    { deadline: null }, { deadline: Infinity }, { minutes: 4 }
  ]) assert.deepEqual(room.autoStep({ ...options, ...overrides }), stopped);
  assert.deepEqual(room.autoStep({ ...options, now: 119999 }), { advance: false, deadline: 120000, running: true });
  assert.deepEqual(room.autoStep(options), { advance: true, deadline: 240000, running: true });
  assert.deepEqual(room.autoStep({ ...options, now: 900000 }), { advance: true, deadline: 1020000, running: true });
  assert.deepEqual(room.autoStep({ ...options, month: 11 }), { advance: true, deadline: 240000, running: false });
});

test('残り時間は秒を切り上げ、負の数は 0 秒にする', () => {
  for (const [ms, label] of [[83000, 'あと 1 分 23 秒'], [45000, 'あと 45 秒'], [200, 'あと 1 秒'], [-200, 'あと 0 秒']]) {
    assert.equal(room.remaining(1000 + ms, 1000), label);
  }
});

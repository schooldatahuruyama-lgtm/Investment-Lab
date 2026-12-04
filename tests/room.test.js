// ルームの入力と記録の確認
const test = require('node:test');
const assert = require('node:assert/strict');
const room = require('../js/room.js');
const { PRODUCTS } = require('../js/data.js');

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

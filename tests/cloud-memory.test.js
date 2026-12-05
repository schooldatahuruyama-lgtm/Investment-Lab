// 練習用の読み書きと監視の確認
const test = require('node:test');
const assert = require('node:assert/strict');
const cloud = require('../js/cloud.js');
const room = require('../js/room.js');
const dataset = require('../js/dataset.js');

const id = 'A'.repeat(20);
const p = room.paths;
const code = 'K7M4QX';
const denied = { code: 'permission' };
const record = { state: '{}', updatedAt: 1 };
const summary = { month: 0, trades: 0, reflections: 0, updatedAt: 1 };

function makeStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
}

async function setup(options = {}) {
  const storage = makeStorage();
  const aAuth = makeStorage();
  const [teacher, other, a] = [makeStorage(), makeStorage(), aAuth].map((authStorage, index) =>
    cloud.createMemory({ storage, authStorage, random: () => index / 4, ...options }));
  const { uid } = await teacher.signInTeacher('guide@example.invalid', 'abcdef');
  await other.signInTeacher('other@example.invalid', 'abcdef');
  const userA = await a.signInAnonymously();
  const meta = room.newMeta({ owner: uid, name: '練習', code, seed: 1, months: 12, cash: 100000, pace: 'student', month: 0, now: 1, keepUntil: 2 });
  const creation = { [p.code(code)]: { room: id }, [p.meta(id)]: meta, [p.teacherRoom(uid, id)]: true };
  return {
    teacher, other, a, aAuth, userA, uid, meta, creation, storage,
    createRoom: () => teacher.update(creation)
  };
}

test('ルームの作成とメタデータの変更は先生と持ち主に限る', async () => {
  const { teacher, a, other, meta, creation, createRoom, uid } = await setup();
  await assert.rejects(a.update(creation), denied);
  assert.equal(await a.get(p.code(code)), null);
  await createRoom();
  assert.deepEqual(await a.get(p.code(code)), { room: id });
  assert.equal(await teacher.get(p.teacherRoom(uid, id)), true);
  await assert.rejects(other.set(p.meta(id), { ...meta, name: '変更' }), denied);
  await teacher.set(p.meta(id) + '/month', 1);
  await assert.rejects(teacher.set(p.meta(id) + '/month', 0), denied);
  await assert.rejects(teacher.set(p.meta(id) + '/seed', 2), denied);
  await assert.rejects(teacher.set(p.code(code), { room: id }), denied);
  await assert.rejects(a.get('codes'), denied);
  assert.equal((await a.get(p.meta(id))).month, 1);
});

test('同じストレージの生徒は別の利用者として同じルームを使う', async () => {
  const { teacher, a, aAuth, userA, createRoom, storage } = await setup();
  assert.match(userA.uid, /^demo-/);
  assert.deepEqual(await a.signInAnonymously(), userA);
  assert.equal(cloud.createMemory({ storage }).currentUser(), null);
  await createRoom();
  const seat = p.seat(id, 12);
  const student = p.student(id, 12);
  const result = p.summary(id, 12);
  await assert.rejects(a.set(p.seat(id, 100), userA.uid), denied);
  await a.set(seat, userA.uid);
  await a.set(student, record);
  const b = cloud.createMemory({ storage, authStorage: makeStorage(), random: () => 0.75 });
  const userB = await b.signInAnonymously();
  assert.notEqual(userA.uid, userB.uid);
  const again = cloud.createMemory({ storage, authStorage: aAuth });
  assert.deepEqual(await again.signInAnonymously(), userA);
  assert.deepEqual(await again.get(student), record);
  await assert.rejects(b.set(seat, userB.uid), denied);
  for (const path of [seat, student, result, p.seats(id), p.summaries(id), 'codes']) {
    await assert.rejects(b.get(path), denied);
  }
  await assert.rejects(b.set(student, record), denied);
  await assert.rejects(b.set(result, summary), denied);
  await assert.rejects(a.set(student, { ...record, state: ' '.repeat(room.STATE_MAX + 1) }), denied);
  await assert.rejects(a.set(student, { ...record, extra: true }), denied);
  await assert.rejects(a.set(p.student(id, 13), record), denied);
  await assert.rejects(a.set(result, { ...summary, month: 61 }), denied);
  await a.update({ [student]: record, [result]: summary });
  assert.deepEqual(await a.get(student), record);
  assert.deepEqual(await teacher.get(student), record);
  assert.deepEqual(await teacher.get(p.seats(id)), { 12: userA.uid });
  assert.deepEqual(await teacher.get(p.summaries(id)), { 12: summary });
  await teacher.remove(seat);
  await b.set(seat, userB.uid);
  assert.deepEqual(await b.get(student), record);
  await assert.rejects(a.set(student, record), denied);
});

test('一括更新は全部成功するか、何も書かない', async () => {
  const { teacher, a, creation, uid, createRoom } = await setup();
  await assert.rejects(teacher.update({ ...creation, ['teachers/' + uid]: true }), denied);
  assert.equal(await teacher.get(p.teacherRooms(uid)), null);
  assert.equal(await a.get(p.meta(id)), null);
  await createRoom();
  await teacher.update({ [p.room(id)]: null, [p.code(code)]: null, [p.teacherRoom(uid, id)]: null });
  assert.equal(await a.get(p.meta(id)), null);
  assert.equal(await a.get(p.code(code)), null);
  assert.equal(await teacher.get(p.teacherRooms(uid)), null);
  await assert.rejects(a.get(p.room(id)), denied);
});

test('親の権限を子に適用し、空の値は消す', async () => {
  const { teacher, a, uid, createRoom } = await setup();
  await createRoom();
  const evals = p.room(id) + '/evals';
  await teacher.set(evals, { 12: { notes: ['ひとつ', null, 'ふたつ'], empty: {}, removed: null } });
  assert.deepEqual(await teacher.get(evals + '/12'), { notes: ['ひとつ', null, 'ふたつ'] });
  await teacher.set(evals + '/12', []);
  assert.equal(await teacher.get(evals), null);
  await assert.rejects(a.get(evals + '/12'), denied);
  assert.ok(cloud.rules.canRead({ teachers: { [uid]: true } }, { uid }, 'teachers/' + uid));
  assert.ok(cloud.rules.canWrite({}, { uid }, p.teacherRoom(uid, id), true));
  assert.ok(!cloud.rules.canWrite({}, { uid }, p.teacherRoom(uid, id), false));
});

test('監視は書きこみ、別のタブのイベント、定期確認で変更だけを受ける', async () => {
  let tick;
  let storageEvent;
  const timers = {
    setInterval: (callback, delay) => { assert.equal(delay, 2000); tick = callback; return 1; },
    clearInterval: id => { assert.equal(id, 1); tick = undefined; }
  };
  const events = {
    addEventListener: (name, callback) => { assert.equal(name, 'storage'); storageEvent = callback; },
    removeEventListener: (name, callback) => { assert.equal(storageEvent, callback); storageEvent = undefined; }
  };
  const { teacher, a, userA, createRoom } = await setup({ timers, events });
  await createRoom();
  const months = [];
  const stop = teacher.watch(p.meta(id) + '/month', month => months.push(month));
  assert.deepEqual(months, [0]);
  await teacher.set(p.meta(id) + '/month', 1);
  await teacher.set(p.meta(id) + '/month', 1);
  assert.deepEqual(months, [0, 1]);
  stop();
  assert.equal(tick, undefined);
  await teacher.set(p.meta(id) + '/month', 2);
  assert.deepEqual(months, [0, 1]);
  const seats = [];
  const end = teacher.watch(p.seat(id, 12), seat => seats.push(seat));
  await a.set(p.seat(id, 12), userA.uid);
  storageEvent({ key: 'investlab.demo.v1' });
  assert.deepEqual(seats, [null, userA.uid]);
  tick();
  assert.deepEqual(seats, [null, userA.uid]);
  await teacher.remove(p.seat(id, 12));
  assert.deepEqual(seats, [null, userA.uid, null]);
  await a.set(p.seat(id, 12), userA.uid);
  tick();
  assert.deepEqual(seats, [null, userA.uid, null, userA.uid]);
  end();
  assert.equal(storageEvent, undefined);
  let error;
  a.watch('codes', assert.fail, err => { error = err; });
  assert.equal(error.code, 'permission');
});

test('練習用もメタデータの名前、整数、商品の形を検査する', async () => {
  const { teacher, meta } = await setup();
  for (const [key, value] of [
    ['seed', 0.5], ['month', 0.5], ['createdAt', -1], ['expiresAt', 0.5],
    ['name', ' '], ['name', ' 練習'], ['products', { x_unknown: true }],
    ['products', { s_mirai: false }], ['products', ['s_mirai']], ['products', []],
    ['products', true], ['products', 'all']
  ]) await assert.rejects(teacher.set(p.meta(id), { ...meta, [key]: value }), denied);
  await teacher.set(p.meta(id), { ...meta, products: { s_mirai: true } });
  assert.deepEqual((await teacher.get(p.meta(id))).products, { s_mirai: true });
  await teacher.set(p.meta(id), meta);
  assert.equal((await teacher.get(p.meta(id))).products, undefined);
});

test('練習用もメタデータの forced の形を検査する', async () => {
  const { teacher, meta, createRoom } = await setup();
  await createRoom();
  const path = p.meta(id);
  assert.equal((await teacher.get(path)).forced, undefined);
  for (const forced of [true, { 1: 'event' }]) {
    await assert.rejects(teacher.set(path, { ...meta, forced }), denied);
  }
  const forced = { 1: ['rate_up'] };
  await teacher.set(path, { ...meta, forced });
  assert.deepEqual((await teacher.get(path)).forced[1], forced[1]);
});

test('先生の一覧は親への単一値を断り、本人が一覧を消せる', async () => {
  const { teacher, other, uid } = await setup();
  const path = p.teacherRooms(uid);
  for (const value of [true, '文字', 1]) await assert.rejects(teacher.set(path, value), denied);
  await teacher.set(path, { [id]: true });
  assert.deepEqual(await teacher.get(path), { [id]: true });
  await assert.rejects(other.remove(path), denied);
  await teacher.remove(path);
  assert.equal(await teacher.get(path), null);
});

test('メタデータを消したあと空になるルームだけを持ち主が消せる', async () => {
  const { teacher, other, a, userA, createRoom } = await setup();
  await createRoom();
  await assert.rejects(other.remove(p.meta(id)), denied);
  await a.set(p.seat(id, 12), userA.uid);
  await assert.rejects(teacher.remove(p.meta(id)), denied);
  await teacher.remove(p.seat(id, 12));
  await teacher.remove(p.meta(id));
  assert.equal(await a.get(p.meta(id)), null);
});

test('利用者の切りかえで練習用の監視と定期確認が止まる', async () => {
  let tick;
  const timers = {
    setInterval: callback => { tick = callback; return 1; },
    clearInterval: () => { tick = undefined; }
  };
  const events = { addEventListener: assert.fail };
  const { teacher, createRoom } = await setup({ timers, events });
  await createRoom();
  const values = [];
  const errors = [];
  teacher.watch(p.meta(id) + '/month', value => values.push(value), error => errors.push(error.code));
  const lateTick = tick;
  await assert.rejects(teacher.signInTeacher('guide@example.invalid', ''), { code: 'auth' });
  await teacher.signInTeacher('guide@example.invalid', 'abcdef');
  assert.equal(tick, lateTick);
  await teacher.set(p.meta(id) + '/month', 1);
  await teacher.signInAnonymously();
  assert.equal(tick, undefined);
  lateTick();
  await teacher.signOut();
  assert.deepEqual(values, [0, 1]);
  assert.deepEqual(errors, ['auth']);
});

test('監視が残っている間は storage イベントの登録を保つ', async () => {
  let registrations = 0;
  const events = {
    addEventListener: () => { registrations++; },
    removeEventListener: () => { registrations--; }
  };
  const { teacher } = await setup({ events });
  const stopA = teacher.watch(p.meta(id), () => {});
  const stopB = teacher.watch(p.meta(id), () => {});
  try {
    assert.equal(registrations, 1);
    stopA();
    assert.equal(registrations, 1);
  } finally {
    stopA();
    stopB();
  }
  assert.equal(registrations, 0);
});

test('メタデータの月と先生のニュースへの子の書きこみを検査する', async () => {
  const { teacher, other, a, createRoom } = await setup();
  await createRoom();
  const path = p.meta(id);
  await assert.rejects(a.set(path + '/month', 1), denied);
  await assert.rejects(a.set(path + '/forced', { 0: ['rate_up'] }), denied);
  await assert.rejects(a.set(path + '/forced/0', ['rate_up']), denied);
  await assert.rejects(other.set(path + '/forced/0', ['rate_up']), denied);
  await teacher.set(path + '/month', 1);
  await assert.rejects(teacher.set(path + '/month', 0), denied);
  await teacher.set(path + '/forced/0', ['rate_up']);
  await assert.rejects(teacher.set(path + '/forced/0', 'rate_up'), denied);
  await assert.rejects(teacher.set(path + '/forced/0', { 10: 'rate_up' }), denied);
  await assert.rejects(teacher.set(path + '/forced/0/1', true), denied);
  assert.deepEqual((await a.get(path)).forced, { 0: ['rate_up'] });
});

test('条件つき書きこみは競合後に最新の値でやり直し、set と同じ決まりを使う', async () => {
  const { teacher, createRoom } = await setup();
  await createRoom();
  const path = p.meta(id);
  const seen = [];
  let competing;
  const next = await teacher.change(path, meta => {
    seen.push(meta.name);
    if (seen.length === 1) competing = teacher.set(path + '/name', '別の名前');
    return { ...meta, name: meta.name + 'を更新' };
  });
  await competing;
  assert.deepEqual(seen, ['練習', '別の名前']);
  assert.equal(next.name, '別の名前を更新');
  assert.deepEqual(await teacher.get(path), next);
  await assert.rejects(teacher.change(path, meta => ({ ...meta, name: ' ' })), denied);
  await assert.rejects(teacher.change(path, () => null), { code: 'invalid' });
  assert.deepEqual(await teacher.get(path), next);
});

test('市場を指定したルームを作れ、市場の値をあとから変えられない', async () => {
  const { teacher, creation, meta } = await setup();
  const extraStart = dataset.ymAdd(dataset.bundledEnd, 1);
  const extra = { start: extraStart, end: extraStart, USD: [150], EUR: [160], AUD: [100] };
  const market = { kind: 'replay', start: '2008-01', extra, custom: [
    { id: 'c1', name: '練習商品', prices: Array(25).fill(1235) }
  ] };
  const path = p.meta(id);
  const value = { ...meta, market, products: { c1: true, r_eur: true } };
  await assert.rejects(teacher.update({ ...creation, [path]: { ...value, market: { ...market, kind: 'bad' } } }), denied);
  const { start: _, ...missingStart } = extra;
  await assert.rejects(teacher.update({
    ...creation, [path]: { ...value, market: { ...market, extra: missingStart } }
  }), denied);
  await teacher.update({ ...creation, [path]: value });
  assert.deepEqual(await teacher.get(path), value);
  await teacher.set(path + '/month', 1);
  await assert.rejects(teacher.set(path + '/market/start', '2008-02'), denied);
  await assert.rejects(teacher.remove(path + '/market/extra/start'), denied);
  await assert.rejects(teacher.set(path + '/market/custom/0/prices/0', 1200), denied);
  await assert.rejects(teacher.remove(path + '/market'), denied);
  await assert.rejects(teacher.remove(path + '/market/custom'), denied);
  assert.deepEqual(await teacher.get(path + '/market'), market);
});

test('60 か月の最大構成の記録を保存し、別の端末で読みこめる', async t => {
  const config = require('../js/config.js');
  const data = require('../js/data.js');
  const portfolio = require('../js/portfolio.js');
  const { teacher, a, userA, meta, creation, storage } = await setup();
  const months = Math.max(...config.PERIODS);
  const cash = Math.max(...config.CASHES);
  const custom = Array.from({ length: 5 }, (_, i) => ({
    id: 'c' + (i + 1), name: '商'.repeat(19) + (i + 1),
    prices: Array(config.HISTORY + months + 1).fill(config.CUSTOM_PRICE_MAX)
  }));
  const market = { kind: 'replay', start: '2008-01', custom };
  const settings = { months, cash, mode: 'life', market };
  const longMeta = { ...meta, ...settings };
  await teacher.update({ ...creation, [p.meta(id)]: longMeta });
  const state = portfolio.newGame({ ...settings, seed: meta.seed });
  const money = config.MAX_MONEY;
  const note = 'あ'.repeat(config.NOTE_MAX);
  const plan = custom.map(item => ({ productId: item.id, qty: config.LIFE.PLAN_QTY_MAX }));
  state.month = months;
  state.finished = true;
  state.cash = money;
  state.holdings = Object.fromEntries(custom.map(item => [
    item.id, { qty: config.CUSTOM_QTY_MAX, cost: money }
  ]));
  state.assetHistory = [cash, ...Array(months).fill(-money)];
  state.life = {
    ...state.life, debt: money, taxPaid: money, saleTax: money, plan,
    ledger: Array.from({ length: months }, (_, i) => ({
      month: i + 1, gross: money, tax: money, insurance: money, bonus: money, living: money,
      event: { id: 'appliance', amount: -money }, interest: money, repaid: money, borrowed: money,
      plan: plan.map(item => ({ ...item, price: config.CUSTOM_PRICE_MAX, bought: false, reason: 'trades' })),
      cash: money, debt: money
    }))
  };
  state.trades = Array.from({ length: config.TRADES_MAX }, (_, i) => ({
    no: i + 1, month: Math.floor(i * months / config.TRADES_MAX), side: 'sell',
    productId: custom[i % custom.length].id, qty: config.CUSTOM_QTY_MAX, price: config.CUSTOM_PRICE_MAX,
    reasons: data.REASONS.map(reason => reason.id), note, reflection: note, tax: money
  }));

  const student = p.student(id, 12);
  await a.set(p.seat(id, 12), userA.uid);
  const secondDevice = cloud.createMemory({ storage, authStorage: makeStorage(), random: () => 0.75 });
  const otherStudent = await secondDevice.signInAnonymously();
  for (const text of [note, '\u0001'.repeat(config.NOTE_MAX - 1) + 'あ']) {
    state.trades.forEach(trade => { trade.note = text; trade.reflection = text; });
    const json = JSON.stringify(state);
    t.diagnostic('記録の JSON の長さ: ' + json.length + ' 文字');
    assert.ok(json.length < room.STATE_MAX, json.length);
    await a.set(student, { state: json, updatedAt: 1 });
    await teacher.remove(p.seat(id, 12));
    await secondDevice.set(p.seat(id, 12), otherStudent.uid);
    assert.deepEqual(room.unpackState(await secondDevice.get(student), longMeta), { state });
    await teacher.remove(p.seat(id, 12));
    await a.set(p.seat(id, 12), userA.uid);
  }
});

test('記録の文字数上限はルーム、練習用、Firebase の決まりで同じ', () => {
  const { readFileSync } = require('node:fs');
  const firebase = require('../docs/setup/rules.json');
  const validation = firebase.rules.rooms.$room.students.$no.state['.validate'];
  assert.equal(Number(validation.match(/\.length <= (\d+)$/)[1]), room.STATE_MAX);
  const source = readFileSync(require.resolve('../js/cloud.js'), 'utf8');
  assert.match(source, /value\.state\.length <= room\.STATE_MAX/);
});

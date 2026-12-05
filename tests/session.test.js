const test = require('node:test');
const assert = require('node:assert/strict');
const cloud = require('../js/cloud.js');
const room = require('../js/room.js');
const session = require('../js/session.js');
const portfolio = require('../js/portfolio.js');
const market = require('../js/market.js');
const { NEWS, PRODUCTS } = require('../js/data.js');

const paths = room.paths;
const currentKey = 'investlab.room.current.v1';
const now = Date.UTC(2026, 11, 5);
const settings = { name: '授業の練習', months: 12, cash: 1000000, keep: '1m', now };

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
}

async function setup(cloudOptions = {}) {
  const db = storage();
  const [teacher, a, b] = [0.1, 0.2, 0.3].map((value) =>
    cloud.createMemory({ storage: db, authStorage: storage(), random: () => value, ...cloudOptions }));
  await teacher.signInTeacher('guide@example.invalid', 'abcdef');
  const { room: id, meta } = await session.createRoom(teacher, { ...settings, random: () => 0 });
  const local = storage(), other = storage();
  const options = { code: meta.code, no: 12, storage: local, now: () => now };
  return {
    teacher, a, b, id, meta, local, other, options,
    key: room.storeKey(id, 12),
    join: () => session.join(a, options),
    sync: (client = a, target = local, locks) => session.createSync(client, {
      room: id, no: 12, storage: target, now: () => now, locks
    }),
    record: () => teacher.get(paths.student(id, 12))
  };
}

function buy(state, qty = 1) {
  const prices = market.generateMarket(state.seed, state.months);
  const trade = portfolio.buy(state, prices, { productId: 'd_teiki', qty, reasons: ['news'] });
  assert.equal(trade.ok, true);
  return trade.state;
}

function advance(state) {
  return portfolio.advance(state, market.generateMarket(state.seed, state.months));
}

test('参加、取引の送信、席の引き継ぎと古い端末の送信拒否', async () => {
  const f = await setup();
  const joined = await f.join();
  assert.equal(joined.no, 12);
  assert.equal(joined.pending, false);
  const state = buy(joined.state);
  const sync = f.sync();
  assert.deepEqual(await sync.save(state), { local: true, status: 'sent' });
  assert.deepEqual(await f.teacher.get(paths.summary(f.id, 12)), room.summarize(state, now));

  const second = { ...f.options, storage: f.other };
  await assert.rejects(session.join(f.b, second), { code: 'taken' });
  await session.releaseSeat(f.teacher, f.id, 12);
  assert.deepEqual((await session.join(f.b, second)).state, state);
  assert.deepEqual(await sync.save(advance(state)), { local: true, status: 'lost' });
  assert.equal(sync.status(), 'lost');
  assert.deepEqual((await session.loadStudent(f.teacher, f.id, 12, f.meta)).state, state);
});

test('通信できない間は端末に残り、再起動後の再送や同じ記録の再送で取引は増えない', async () => {
  const f = await setup();
  const state = buy((await f.join()).state);
  const offline = { ...f.a, update: async () => { throw { code: 'network' }; } };
  const sync = f.sync(offline);
  assert.deepEqual(await sync.save(state), { local: true, status: 'pending' });
  assert.equal(await f.record(), null);
  const pending = JSON.parse(f.local.getItem(f.key));
  assert.equal(pending.pending, true);
  assert.deepEqual(pending.state, state);
  const retry = f.sync();
  assert.equal(retry.status(), 'pending');
  assert.equal(await retry.flush(), 'sent');
  assert.equal(JSON.parse(f.local.getItem(f.key)).pending, false);
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, state);
  assert.deepEqual(await retry.save(state), { local: true, status: 'sent' });
  assert.equal(room.unpackState(await f.record(), f.meta).state.trades.length, 1);
});

test('最初の送信が終わるまで次の通信を待ち、間の記録は最後の記録で置きかえる', async () => {
  const f = await setup();
  const first = buy((await f.join()).state);
  const second = advance(first);
  const last = advance(second);
  let release, started;
  const hold = new Promise((resolve) => { release = resolve; });
  const sending = new Promise((resolve) => { started = resolve; });
  const updates = [];
  const client = { ...f.a, update: async (values) => {
    updates.push(values);
    if (updates.length === 1) {
      started();
      await hold;
    }
    await f.a.update(values);
  } };
  const sync = f.sync(client);
  const a = sync.save(first);
  await sending;
  const b = sync.save(second);
  const c = sync.save(last);
  assert.equal(updates.length, 1);
  assert.deepEqual(JSON.parse(f.local.getItem(f.key)).state, last);
  release();
  assert.deepEqual((await Promise.all([a, b, c])).map((result) => result.status), ['sent', 'sent', 'sent']);
  assert.deepEqual(updates.map((values) => values[paths.summary(f.id, 12)].month), [first.month, last.month]);
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, last);
});

test('先行する送信中に保存できなくなっても、その後の取引をすべて送る', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  const first = buy(original);
  const second = buy(first, 2);
  let release, started;
  const hold = new Promise((resolve) => { release = resolve; });
  const sending = new Promise((resolve) => { started = resolve; });
  const client = { ...f.a, update: async (values) => {
    if (values[paths.student(f.id, 12)].state === JSON.stringify(first)) {
      started();
      await hold;
    }
    await f.a.update(values);
  } };
  const target = { ...f.local };
  const sync = f.sync(client, target);
  const a = sync.save(first);
  await sending;
  target.setItem = (key, value) => {
    if (JSON.parse(value).state.trades.length > 1) throw new Error('storage');
    f.local.setItem(key, value);
  };
  const b = sync.save(second);
  assert.equal(sync.memoryOnly(), true);
  release();
  assert.deepEqual(await a, { local: true, status: 'sent' });
  assert.deepEqual(await b, { local: false, status: 'sent' });
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, second);
  assert.deepEqual(sync.latest(original), second);

  const third = buy(sync.latest(original), 3);
  assert.deepEqual(await sync.save(third), { local: false, status: 'sent' });
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, third);
});

test('参加・再開で端末に保存できなくても、採った取引に次の取引を足して送る', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  const first = buy(original);
  await f.a.set(paths.student(f.id, 12), room.packState(first, now + 1));
  const target = { ...f.local, setItem: () => { throw new Error('storage'); } };
  const options = { ...f.options, storage: target };
  for (const enter of [session.join, session.resume]) {
    const remote = room.unpackState(await f.record(), f.meta).state;
    const result = await enter(f.a, options);
    assert.equal(result.localFailed, true);
    assert.deepEqual(result.state, remote);
    const { state, pending, syncedAt } = result;
    const sync = session.createSync(f.a, {
      ...options, room: f.id, meta: f.meta, initial: { state, pending, syncedAt }, memoryOnly: true
    });
    assert.deepEqual(sync.latest(original), remote);
    const next = buy(sync.latest(original), 2);
    assert.deepEqual(await sync.save(next), { local: false, status: 'sent' });
    assert.deepEqual(room.unpackState(await f.record(), f.meta).state, next);
    assert.ok((await f.record()).updatedAt > syncedAt);
  }
});

test('端末に書けるようになると最新の記録を保存し、別のタブの記録も読み直す', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  const target = { ...f.local, setItem: () => { throw new Error('storage'); } };
  const sync = f.sync(f.a, target);
  const first = buy(original);
  await sync.save(first);
  assert.equal(sync.memoryOnly(), true);

  target.setItem = f.local.setItem;
  const second = buy(sync.latest(original), 2);
  assert.deepEqual(await sync.save(second), { local: true, status: 'sent' });
  assert.equal(sync.memoryOnly(), false);
  assert.deepEqual(JSON.parse(f.local.getItem(f.key)).state, second);

  const other = buy(second, 3);
  assert.deepEqual(await f.sync().save(other), { local: true, status: 'sent' });
  assert.deepEqual(sync.latest(second), other);
});

test('端末を使わない間は別のタブが書いた古い記録を読まずに送る', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  let offline = true;
  const client = { ...f.a, update: async (values) => {
    if (offline) throw { code: 'network' };
    await f.a.update(values);
  } };
  const target = { ...f.local, setItem: () => { throw new Error('storage'); } };
  const sync = f.sync(client, target);
  const first = buy(original);
  assert.deepEqual(await sync.save(first), { local: false, status: 'pending' });
  f.local.setItem(f.key, JSON.stringify({ meta: f.meta, state: buy(original, 2), pending: true }));
  let reads = 0;
  target.getItem = (key) => {
    reads++;
    return f.local.getItem(key);
  };

  offline = false;
  assert.deepEqual(sync.latest(original), first);
  assert.equal(await sync.flush(), 'sent');
  assert.equal(reads, 0);
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, first);
});

test('送信完了時に端末への書き込みが失敗しても送信済みになる', async () => {
  const f = await setup();
  const state = buy((await f.join()).state);
  const target = { ...f.local, setItem: (key, value) => {
    if (!JSON.parse(value).pending) throw new Error('storage');
    f.local.setItem(key, value);
  } };
  const sync = f.sync(f.a, target);
  assert.deepEqual(await sync.save(state), { local: true, status: 'sent' });
  assert.equal(sync.memoryOnly(), true);
  assert.equal(await sync.flush(), 'sent');
  assert.equal((await f.record()).updatedAt, now);
});

test('送信完了時に端末へ書けなくなったら別のタブが保存した新しい記録を引き継ぐ', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  let release, started;
  const hold = new Promise((resolve) => { release = resolve; });
  const sending = new Promise((resolve) => { started = resolve; });
  const client = { ...f.a, update: async (values) => {
    started();
    await hold;
    await f.a.update(values);
  } };
  const offline = { ...f.a, update: async () => { throw { code: 'network' }; } };
  const syncA = f.sync(client);
  const syncB = f.sync(offline);
  const firstSave = syncA.save(buy(original));
  await sending;
  const second = buy(syncB.latest(original), 2);
  assert.deepEqual(await syncB.save(second), { local: true, status: 'pending' });
  f.local.setItem = () => { throw new Error('storage'); };

  release();
  assert.deepEqual(await firstSave, { local: true, status: 'pending' });
  assert.equal(syncA.memoryOnly(), true);
  assert.deepEqual(syncA.latest(), second);
  assert.deepEqual(JSON.parse((await f.record()).state).trades.map((trade) => trade.qty), [1]);

  const third = buy(syncA.latest(), 3);
  assert.deepEqual(await syncA.save(third), { local: false, status: 'sent' });
  assert.deepEqual(JSON.parse((await f.record()).state).trades.map((trade) => trade.qty), [1, 2, 3]);
});

test('席を引き継いだ端末がふり返りを書き直すと、その文が残る', async () => {
  const f = await setup();
  const state = buy((await f.join()).state);
  const first = portfolio.setReflection(state, state.trades[0].no, '最初のふり返り');
  await f.sync().save(first);
  assert.equal(JSON.parse(f.local.getItem(f.key)).syncedAt, (await f.record()).updatedAt);
  session.leave(f.local);
  await session.releaseSeat(f.teacher, f.id, 12);

  const joined = await session.join(f.b, { ...f.options, storage: f.other });
  assert.deepEqual(joined.state, first);
  const edited = portfolio.setReflection(joined.state, state.trades[0].no, '書き直したふり返り');
  await f.sync(f.b, f.other).save(edited);
  session.leave(f.other);
  await session.releaseSeat(f.teacher, f.id, 12);

  const resumed = await f.join();
  assert.deepEqual(resumed.state, edited);
  assert.equal(resumed.pending, false);
  assert.equal(JSON.parse(f.local.getItem(f.key)).syncedAt, (await f.record()).updatedAt);
});

test('サーバーが変わっていなければオフラインで書き直したふり返りを再送する', async () => {
  const f = await setup();
  const state = buy((await f.join()).state);
  const first = portfolio.setReflection(state, state.trades[0].no, '最初のふり返り');
  await f.sync().save(first);
  const edited = portfolio.setReflection(first, state.trades[0].no, '通信なしで書いたふり返り');
  const offline = { ...f.a, update: async () => { throw { code: 'network' }; } };
  assert.equal((await f.sync(offline).save(edited)).status, 'pending');
  assert.equal(JSON.parse(f.local.getItem(f.key)).syncedAt, (await f.record()).updatedAt);
  const resumed = await session.resume(f.a, f.options);
  assert.deepEqual(resumed.state, edited);
  assert.equal(resumed.pending, true);
  assert.equal(await f.sync().flush(), 'sent');
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, edited);
});

test('端末の記録が壊れていたらサーバーを使い、サーバーだけが壊れていたら参加で知らせる', async () => {
  const f = await setup();
  const state = (await f.join()).state;
  await f.a.set(paths.student(f.id, 12), { state: '{}', updatedAt: now });
  f.local.removeItem(f.key);
  await assert.rejects(f.join(), { code: 'broken' });
  await f.a.set(paths.student(f.id, 12), room.packState(state, now));
  for (const broken of ['壊れた JSON', JSON.stringify({ meta: f.meta, state: {}, pending: true })]) {
    f.local.setItem(f.key, broken);
    assert.deepEqual((await f.join()).state, state);
  }
});

test('同じ端末で番号を切り替えても元の番号の未送信の取引は残り、再送できる', async () => {
  const f = await setup();
  const state = buy((await f.join()).state);
  const offline = { ...f.a, update: async () => { throw { code: 'network' }; } };
  assert.equal((await f.sync(offline).save(state)).status, 'pending');
  session.leave(f.local);

  const next = await session.join(f.a, { ...f.options, no: 13 });
  assert.equal(next.state.trades.length, 0);
  const otherState = buy(advance(next.state));
  const otherSync = session.createSync(f.a, { ...f.options, room: f.id, no: 13 });
  assert.equal((await otherSync.save(otherState)).status, 'sent');
  session.leave(f.local);

  const joined = await f.join();
  assert.deepEqual(joined.state, state);
  assert.equal(joined.pending, true);
  assert.equal(await f.sync().flush(), 'sent');
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, state);
  assert.deepEqual(JSON.parse(f.local.getItem(room.storeKey(f.id, 13))).state, otherState);
});

test('参加中の印、オフラインでの再開、授業から出たあとの端末の記録', async () => {
  const f = await setup();
  assert.equal(await session.resume(f.a, f.options), null);
  const state = buy((await f.join()).state);
  const offline = { ...f.a, signInAnonymously: async () => { throw { code: 'network' }; },
    update: async () => { throw { code: 'network' }; } };
  await f.sync(offline).save(state);
  const resumed = await session.resume(offline, f.options);
  assert.equal(resumed.offline, true);
  assert.equal(resumed.pending, true);
  assert.deepEqual(resumed.state, state);
  assert.deepEqual(JSON.parse(f.local.getItem(currentKey)), { room: f.id, no: 12, code: f.meta.code });
  session.leave(f.local);
  assert.equal(await session.resume(f.a, f.options), null);
  assert.deepEqual(JSON.parse(f.local.getItem(f.key)).state, state);
});

test('存在しないコード、期限切れ、閉じたルームを区別する', async () => {
  const f = await setup();
  await assert.rejects(session.join(f.a, { ...f.options, code: 'BBBBBB' }), { code: 'code' });
  await assert.rejects(session.join(f.a, { ...f.options, now: f.meta.expiresAt + 1 }), { code: 'closed' });
  await f.join();
  await f.teacher.set(paths.meta(f.id) + '/closed', true);
  await assert.rejects(session.resume(f.a, f.options), { code: 'closed' });
  assert.ok(f.local.getItem(currentKey));
});

test('コードの重複を試し直し、5 回重複したら失敗する', async () => {
  const f = await setup();
  let count = 0;
  const created = await session.createRoom(f.teacher, { ...settings, random: () => count++ < 6 ? 0 : 0.5 });
  assert.notEqual(created.meta.code, f.meta.code);
  assert.equal(created.meta.pace, 'teacher');
  assert.equal(created.meta.month, 0);
  count = 0;
  await assert.rejects(session.createRoom(f.teacher, { ...settings, random: () => { count++; return 0; } }), { code: 'invalid' });
  assert.equal(count, 5 * 6);
  await f.a.signInAnonymously();
  await assert.rejects(session.createRoom(f.a, settings), { code: 'permission' });
});

test('一覧は新しい順で期限と欠けた行を確認し、削除すると生徒は再開できない', async () => {
  const f = await setup();
  await f.join();
  const later = await session.createRoom(f.teacher, { ...settings, now: f.meta.expiresAt, random: () => 0.5 });
  const uid = f.teacher.currentUser().uid;
  const stale = paths.teacherRoom(uid, 'Z'.repeat(20));
  await f.teacher.set(stale, true);
  const listed = await session.listRooms(f.teacher, f.meta.expiresAt + 1);
  assert.deepEqual(listed.map(({ room, expired }) => [room, expired]), [[later.room, false], [f.id, true]]);
  assert.equal(await f.teacher.get(stale), null);
  await session.deleteRoom(f.teacher, f.id);
  assert.equal(await f.teacher.get(paths.code(f.meta.code)), null);
  assert.equal(await f.teacher.get(paths.meta(f.id)), null);
  assert.equal(await f.teacher.get(paths.teacherRoom(uid, f.id)), null);
  await assert.rejects(session.resume(f.a, f.options), { code: 'code' });
  assert.ok(f.local.getItem(currentKey));
});

test('参加状況の監視は出席番号だけを返し、停止後は呼び出さない', async () => {
  let poll;
  const f = await setup({ timers: {
    setInterval: (fn) => { poll = fn; return 1; },
    clearInterval: () => { poll = undefined; }
  } });
  const views = [];
  const stop = session.watchRoom(f.teacher, f.id, (view) => views.push(view), assert.fail);
  try {
    assert.deepEqual(views.at(-1), { meta: f.meta, seats: {}, summary: {} });
    await f.join();
    poll();
    assert.deepEqual(views.at(-1).seats, { 12: true });
    assert.deepEqual(await session.loadStudent(f.teacher, f.id, 12, f.meta), { empty: true });
    await f.sync().save(room.newState(f.meta));
    poll();
    assert.equal(views.at(-1).summary[12].month, 0);
  } finally {
    stop();
  }
  assert.equal(poll, undefined);
  const count = views.length;
  await session.releaseSeat(f.teacher, f.id, 12);
  assert.equal(views.length, count);
});

test('保存期間の 31 日、92 日、年度末を日本時間で計算する', () => {
  const stamp = (text) => Date.parse(text + '+09:00');
  const end = stamp('2027-03-31T23:59:59');
  const next = stamp('2028-03-31T23:59:59');
  assert.equal(session.keepUntil('1m', now), now + 31 * 86400000);
  assert.equal(session.keepUntil('3m', now), now + 92 * 86400000);
  assert.equal(session.keepUntil('year', stamp('2026-12-31T23:59:59')), end);
  assert.equal(session.keepUntil('year', stamp('2027-03-31T00:00:00')), end);
  assert.equal(session.keepUntil('year', end), end);
  assert.equal(session.keepUntil('year', end + 1), next);
  assert.equal(session.keepUntil('year', stamp('2027-04-01T00:00:00')), next);
});

test('削除したルームのコードが再発行されても別の授業に自動では参加しない', async () => {
  const f = await setup();
  await f.join();
  await session.deleteRoom(f.teacher, f.id);
  let count = 0;
  const replacement = await session.createRoom(f.teacher, { ...settings, random: () => count++ < 6 ? 0 : 0.5 });
  assert.equal(replacement.meta.code, f.meta.code);
  assert.notEqual(replacement.room, f.id);
  await assert.rejects(session.resume(f.a, f.options), { code: 'code' });
  assert.equal(await f.teacher.get(paths.seat(replacement.room, 12)), null);
});

test('同じ番号の送信順は退出と再参加をまたいで保つ', async () => {
  const f = await setup();
  let release, started;
  const hold = new Promise((resolve) => { release = resolve; });
  const sending = new Promise((resolve) => { started = resolve; });
  const updates = [];
  const client = { ...f.a, update: async (values) => {
    updates.push(values);
    if (updates.length === 1) {
      started();
      await hold;
    }
    await f.a.update(values);
  } };
  const first = buy((await f.join()).state);
  const oldSave = f.sync(client).save(first);
  await sending;
  session.leave(f.local);
  const rejoined = await session.join(client, f.options);
  assert.deepEqual(rejoined.state, first);
  const last = advance(rejoined.state);
  const newSave = f.sync(client).save(last);
  assert.equal(updates.length, 1);
  release();
  assert.deepEqual((await Promise.all([oldSave, newSave])).map((result) => result.status), ['pending', 'sent']);
  assert.deepEqual(updates.map((values) => values[paths.summary(f.id, 12)].month), [first.month, last.month]);
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, last);
});

test('文字数の上限ちょうどは送り、1 文字超えた記録は端末だけに残す', async () => {
  const f = await setup();
  const state = { ...(await f.join()).state, padding: '' };
  const padding = 'あ'.repeat(room.STATE_MAX - JSON.stringify(state).length);
  let updates = 0;
  const client = { ...f.a, update: async (values) => {
    updates++;
    await f.a.update(values);
  } };
  const sync = f.sync(client);
  assert.equal((await sync.save({ ...state, padding })).status, 'sent');
  assert.equal((await f.record()).state.length, room.STATE_MAX);
  const large = { ...state, padding: padding + 'あ' };
  assert.deepEqual(await sync.save(large), { local: true, status: 'toobig' });
  assert.equal(await sync.flush(), 'toobig');
  assert.equal(await f.sync(client).flush(), 'toobig');
  assert.equal(updates, 1);
  const stored = JSON.parse(f.local.getItem(f.key));
  assert.equal(stored.pending, true);
  assert.deepEqual(stored.state, large);
});

test('送信を断られても席が残っていれば、次に再送できる', async () => {
  const f = await setup();
  const state = buy((await f.join()).state);
  let denied = true;
  const client = { ...f.a, update: async (values) => {
    if (denied) throw { code: 'permission' };
    await f.a.update(values);
  } };
  const sync = f.sync(client);
  assert.equal((await sync.save(state)).status, 'pending');
  assert.equal(JSON.parse(f.local.getItem(f.key)).pending, true);
  denied = false;
  assert.equal(await sync.flush(), 'sent');
  assert.deepEqual(room.unpackState(await f.record(), f.meta).state, state);

  await session.releaseSeat(f.teacher, f.id, 12);
  assert.equal((await sync.save(advance(state))).status, 'lost');
});

test('操作前に、有効で内容の異なる端末の記録だけを採用する', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  const latest = buy(original);
  assert.equal(session.latestState(f.local.getItem(f.key), original, f.meta), original);
  assert.deepEqual(session.latestState(JSON.stringify({ meta: f.meta, state: latest }), original, f.meta), latest);
  for (const text of [null, '壊れた JSON', JSON.stringify({ meta: f.meta, state: {} })]) {
    assert.equal(session.latestState(text, original, f.meta), original);
  }
});

function fakeLocks(expectedName) {
  let tail = Promise.resolve();
  let held = false;
  return {
    get held() { return held; },
    request(name, action) {
      assert.equal(name, expectedName);
      const task = tail.then(async () => {
        held = true;
        try { return await action(); } finally { held = false; }
      });
      tail = task.catch(() => {});
      return task;
    }
  };
}

test('同じ席のタブが順に売買すると、ロック取得後の最新の記録が送られる', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  const lockName = 'investlab-sync-' + f.id + '-12';
  const locks = fakeLocks(lockName);
  let release;
  const hold = locks.request(lockName, () => new Promise((resolve) => { release = resolve; }));
  await Promise.resolve();
  const sent = [];
  const client = { ...f.a, update: async (values) => {
    assert.equal(locks.held, true);
    sent.push(JSON.parse(values[paths.student(f.id, 12)].state));
    await f.a.update(values);
  } };
  const a = f.sync(client, f.local, locks);
  const b = f.sync(client, f.local, locks);
  const first = a.save(buy(session.latestState(f.local.getItem(f.key), original, f.meta)));
  await Promise.resolve();
  const latest = buy(session.latestState(f.local.getItem(f.key), original, f.meta), 2);
  const second = b.save(latest);
  release();
  await hold;
  assert.deepEqual(await Promise.all([first, second]), [{ local: true, status: 'sent' }, { local: true, status: 'sent' }]);
  assert.deepEqual(sent, [latest]);
  assert.deepEqual(JSON.parse((await f.record()).state).trades.map((trade) => trade.qty), [1, 2]);
});

for (const useLocks of [true, false]) {
  test('送信中に別のタブが保存した記録は次の flush まで未送信のまま残る（ロック' +
      (useLocks ? 'あり' : 'なし') + '）', async () => {
    const f = await setup();
    const original = (await f.join()).state;
    const locks = useLocks ? fakeLocks('investlab-sync-' + f.id + '-12') : undefined;
    let release, started;
    const hold = new Promise((resolve) => { release = resolve; });
    const sending = new Promise((resolve) => { started = resolve; });
    const sent = [];
    const client = { ...f.a, update: async (values) => {
      if (locks) assert.equal(locks.held, true);
      sent.push(JSON.parse(values[paths.student(f.id, 12)].state));
      if (sent.length === 1) {
        started();
        await hold;
      }
      await f.a.update(values);
    } };
    const a = f.sync(client, f.local, locks);
    const b = f.sync(client, f.local, locks);
    const first = buy(original);
    const firstSave = a.save(first);
    await sending;
    const latest = buy(session.latestState(f.local.getItem(f.key), original, f.meta), 2);
    // タブ B が保存した直後、まだ送信を始めていない状態を再現する。
    f.local.setItem(f.key, JSON.stringify({ meta: f.meta, state: latest, pending: true, syncedAt: null }));
    release();
    assert.deepEqual(await firstSave, { local: true, status: 'pending' });
    assert.deepEqual(JSON.parse((await f.record()).state), first);
    assert.equal(JSON.parse(f.local.getItem(f.key)).pending, true);
    assert.equal(await b.flush(), 'sent');
    assert.deepEqual(sent, [first, latest]);
    assert.deepEqual(JSON.parse((await f.record()).state), latest);
    assert.equal(JSON.parse(f.local.getItem(f.key)).pending, false);
  });
}

test('別々の送信キューから同じ席に送っても、先の通信を待ってから新しい記録を送る', async () => {
  const f = await setup();
  const original = (await f.join()).state;
  const locks = fakeLocks('investlab-sync-' + f.id + '-12');
  let release, started;
  const hold = new Promise((resolve) => { release = resolve; });
  const sending = new Promise((resolve) => { started = resolve; });
  const sent = [];
  const update = async (values) => {
    sent.push(JSON.parse(values[paths.student(f.id, 12)].state));
    if (sent.length === 1) {
      started();
      await hold;
    }
    await f.a.update(values);
  };
  // クラウドの接続先と端末の保存場所を共有し、タブ内の送信キューは分ける。
  const a = f.sync({ ...f.a, update }, f.local, locks);
  const b = f.sync({ ...f.a, update }, f.local, locks);
  const first = buy(original);
  const firstSave = a.save(first);
  await sending;
  const latest = buy(session.latestState(f.local.getItem(f.key), original, f.meta), 2);
  const secondSave = b.save(latest);
  await Promise.resolve();
  await Promise.resolve();
  const sentWhileWaiting = sent.slice();
  release();
  assert.deepEqual(await Promise.all([firstSave, secondSave]), [
    { local: true, status: 'pending' }, { local: true, status: 'sent' }
  ]);
  assert.deepEqual(sentWhileWaiting, [first]);
  assert.deepEqual(sent, [first, latest]);
  assert.deepEqual(JSON.parse((await f.record()).state), latest);
});

test('先生が進めるルームの作成と月の更新', async () => {
  const { teacher, a } = await setup();
  const products = ['d_teiki'];
  const { room: id, meta } = await session.createRoom(teacher, {
    ...settings, pace: 'teacher', products, random: () => 0.5
  });
  assert.equal(meta.pace, 'teacher');
  assert.equal(meta.month, 0);
  assert.deepEqual(meta.products, { d_teiki: true });
  await assert.rejects(session.advanceTo(teacher, id, 1, { cancelled: () => true }), { code: 'cancelled' });
  assert.equal((await teacher.get(paths.meta(id))).month, 0);
  const results = await Promise.all([
    session.advanceTo(teacher, id, 1, { cancelled: () => false }), session.advanceTo(teacher, id, 1)
  ]);
  assert.deepEqual(results.map(result => result.month), [1, 1]);
  assert.equal((await session.advanceTo(teacher, id, 0)).month, 1);
  for (const month of [13, 1.5, '2']) await assert.rejects(session.advanceTo(teacher, id, month), { code: 'invalid' });
  assert.equal((await session.advanceTo(teacher, id, 12)).month, 12);
  await a.signInAnonymously();
  await assert.rejects(session.advanceTo(a, id, 12), { code: 'permission' });
});

test('当月の先生のニュースを書き、メタデータの変更と削除を監視する', async () => {
  const { teacher, a } = await setup();
  const { room: id, meta } = await session.createRoom(teacher, {
    ...settings, pace: 'teacher', random: () => 0.5
  });
  const values = [], errors = [];
  const stop = session.watchMeta(teacher, id, value => values.push(value), error => errors.push(error));
  try {
    assert.equal(values[0].month, 0);
    const base = market.generateMarket(meta.seed, meta.months);
    const idsAt = month => NEWS.filter(tpl => !market.newsAt(base, month).some(item => item.id === tpl.id))
      .map(tpl => tpl.id);
    const [firstAtZero] = idsAt(0);
    assert.deepEqual((await session.forceNews(teacher, id, 0, firstAtZero)).forced, { 0: [firstAtZero] });
    await session.advanceTo(teacher, id, 1);
    assert.equal(values.at(-1).month, 1);
    const [first, second, third, fourth] = idsAt(1);
    await assert.rejects(session.forceNews(teacher, id, 0, first), { code: 'stale' });
    await assert.rejects(session.forceNews(teacher, id, 1, 'unknown'), { code: 'invalid', reason: 'unknown' });
    for (const newsId of [first, second, third]) await session.forceNews(teacher, id, 1, newsId);
    assert.deepEqual(values.at(-1).forced, { 0: [firstAtZero], 1: [first, second, third] });
    await assert.rejects(session.forceNews(teacher, id, 1, first), { code: 'invalid', reason: 'duplicate' });
    await assert.rejects(session.forceNews(teacher, id, 1, fourth), { code: 'invalid', reason: 'full' });
    await a.signInAnonymously();
    await assert.rejects(session.forceNews(a, id, 1, fourth), { code: 'permission' });
    await session.advanceTo(teacher, id, 12);
    await assert.rejects(session.forceNews(teacher, id, 12, fourth), { code: 'invalid', reason: 'finished' });
    await teacher.set(paths.meta(id) + '/forced/12', ['unknown']);
    assert.deepEqual(errors, [{ code: 'invalid' }]);
    await session.deleteRoom(teacher, id);
    assert.equal(values.at(-1), null);
  } finally {
    stop();
  }
});

test('同期のメタデータだけを更新し、メモリ専用の記録は端末に書かない', async () => {
  const env = await setup();
  const joined = await env.join();
  const record = { meta: joined.meta, state: buy(joined.state), pending: true, syncedAt: 42 };
  env.local.setItem(env.key, JSON.stringify(record));
  const sync = env.sync();
  const next = { ...record.meta, forced: { 0: ['rate_up'] } };
  assert.equal(sync.setMeta(next), true);
  assert.deepEqual(JSON.parse(env.local.getItem(env.key)), { ...record, meta: next });
  assert.equal(sync.status(), 'pending');
  assert.equal(sync.setMeta({ ...next, code: 'K7M4QX' }), false);
  assert.deepEqual(JSON.parse(env.local.getItem(env.key)), { ...record, meta: next });

  const memory = session.createSync(env.a, {
    room: env.id, no: 12, storage: env.local, memoryOnly: true, initial: record, now
  });
  const newer = { ...next, forced: { 0: ['rate_down'] } };
  assert.equal(memory.setMeta(newer), true);
  assert.deepEqual(memory.latest(), record.state);
  assert.equal(memory.status(), 'pending');
  assert.equal(memory.memoryOnly(), true);
  assert.deepEqual(JSON.parse(env.local.getItem(env.key)), { ...record, meta: next });
  await memory.save(record.state);
  assert.deepEqual(JSON.parse(env.local.getItem(env.key)).meta, newer);
});

test('使える商品を id の配列で指定し、全商品なら保存を省く', async () => {
  const { teacher } = await setup();
  for (const products of [[], ['unknown'], ['d_teiki', 'unknown'], { d_teiki: true }, null, Array(1)]) {
    await assert.rejects(session.createRoom(teacher, { ...settings, products, random: () => 0.5 }),
      { code: 'invalid' });
  }
  const partial = await session.createRoom(teacher, {
    ...settings, products: ['d_teiki', 'd_teiki'], random: () => 0.5
  });
  assert.deepEqual((await teacher.get(paths.meta(partial.room))).products, { d_teiki: true });
  const all = await session.createRoom(teacher, {
    ...settings, products: PRODUCTS.filter(product => !product.real).map(product => product.id), random: () => 0.75
  });
  assert.equal((await teacher.get(paths.meta(all.room))).products, undefined);
});

test('先生の2画面が同じメタデータから更新するとき、最新の月とニュースで判定し直す', async () => {
  for (const scenario of ['different', 'duplicate', 'stale', 'full', 'advance', 'cancelled']) {
    const { teacher } = await setup();
    const { room: id, meta } = await session.createRoom(teacher, {
      ...settings, pace: 'teacher', random: () => 0.5
    });
    const path = paths.meta(id);
    const base = market.generateMarket(meta.seed, meta.months);
    const ids = NEWS.filter(tpl => !market.newsAt(base, 0).some(item => item.id === tpl.id))
      .map(tpl => tpl.id);
    if (scenario === 'full') {
      for (const newsId of ids.slice(0, 2)) await session.forceNews(teacher, id, 0, newsId);
    }
    const before = await teacher.get(path);
    const seen = [];
    let competing;
    const firstTab = {
      ...teacher,
      change: (path, fn) => teacher.change(path, value => {
        seen.push(value);
        const next = fn(value);
        if (seen.length === 1) {
          if (scenario === 'advance') competing = session.advanceTo(teacher, id, 2);
          else if (scenario === 'stale') competing = session.advanceTo(teacher, id, 1);
          else {
            const index = scenario === 'duplicate' ? 0 : scenario === 'full' ? 2 : 1;
            competing = session.forceNews(teacher, id, 0, ids[index]);
          }
        }
        return next;
      })
    };

    if (scenario === 'cancelled') {
      await assert.rejects(session.advanceTo(firstTab, id, 1, { cancelled: () => !!competing }), { code: 'cancelled' });
      assert.equal((await teacher.get(path)).month, 0);
    } else if (scenario === 'advance') {
      assert.equal((await session.advanceTo(firstTab, id, 1)).month, 2);
    } else {
      const result = session.forceNews(firstTab, id, 0, ids[scenario === 'full' ? 3 : 0]);
      if (scenario === 'different') assert.deepEqual((await result).forced, { 0: [ids[1], ids[0]] });
      if (scenario === 'duplicate') await assert.rejects(result, { code: 'invalid', reason: 'duplicate' });
      if (scenario === 'stale') await assert.rejects(result, { code: 'stale' });
      if (scenario === 'full') await assert.rejects(result, { code: 'invalid', reason: 'full' });
    }
    assert.equal(seen.length, 2, scenario);
    assert.deepEqual(seen[0], before);
    assert.deepEqual(seen[1], await competing);
    if (scenario === 'stale') assert.equal((await teacher.get(path)).forced, before.forced);
    if (scenario === 'full') {
      assert.deepEqual((await teacher.get(path)).forced, { 0: ids.slice(0, 3) });
      for (const newsId of ids.slice(3, 5)) {
        await assert.rejects(session.forceNews(teacher, id, 0, newsId), { code: 'invalid', reason: 'full' });
      }
    }
  }
});

test('最新の状態を返す前に同じ記録のメタデータを受け取れる', async () => {
  const env = await setup();
  const joined = await env.join();
  const sync = env.sync();
  const meta = { ...joined.meta, forced: { 0: ['rate_up'] } };
  const state = buy(joined.state);
  env.local.setItem(env.key, JSON.stringify({ meta, state, pending: true, syncedAt: null }));
  let received = false;
  const latest = sync.latest(joined.state, (record) => {
    assert.deepEqual(record.meta, meta);
    assert.deepEqual(record.state, state);
    received = true;
  });
  assert.equal(received, true);
  assert.deepEqual(latest, state);
});


test('生徒と自動のルームも開始から作れ、知らない進め方は断る', async () => {
  const { teacher } = await setup();
  for (const [pace, random] of [['student', 0.25], ['auto', 0.5]]) {
    const { room: id, meta } = await session.createRoom(teacher, { ...settings, pace, random: () => random });
    assert.equal(meta.pace, pace);
    assert.equal(meta.month, 0);
    assert.equal((await session.advanceTo(teacher, id, 1)).month, 1);
  }
  await assert.rejects(session.createRoom(teacher, { ...settings, pace: 'unknown' }), { code: 'invalid' });
});

test('クラスの記録を番号順の入力に対応させ、個別の失敗を残す', async () => {
  const f = await setup();
  const state = buy((await f.join()).state);
  await f.sync().save(state);
  await session.join(f.b, { ...f.options, no: 13, storage: f.other });
  await f.b.set(paths.student(f.id, 13), { state: '{', updatedAt: now });
  const client = {
    get(path) {
      if (path === paths.student(f.id, 14)) return Promise.reject({ code: 'network' });
      return f.teacher.get(path);
    }
  };
  assert.deepEqual(await session.loadClass(client, f.id, f.meta, [13, 12, 15, 14]), [
    { no: 13, state: null, error: 'broken' },
    { no: 12, state, error: null },
    { no: 15, state: null, error: 'empty' },
    { no: 14, state: null, error: 'network' }
  ]);
});

test('クラスの記録の読み込みは同時に 6 人まで', async () => {
  const f = await setup();
  const numbers = Array.from({ length: 14 }, (_, i) => i + 1);
  let active = 0, peak = 0;
  const client = {
    async get(path) {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setImmediate(resolve));
      try {
        return await f.teacher.get(path);
      } finally {
        active--;
      }
    }
  };
  const result = await session.loadClass(client, f.id, f.meta, numbers);
  assert.equal(peak, 6);
  assert.deepEqual(result, numbers.map((no) => ({ no, state: null, error: 'empty' })));
  assert.deepEqual(await session.loadClass(client, f.id, f.meta, []), []);
});

test('評価をオブジェクトと番号付き配列から読み、形がおかしい評価を捨てる', async () => {
  const f = await setup();
  const evaluation = { views: { knowledge: { level: 'A' } }, updatedAt: now };
  const commentOnly = { comment: '全体のメモ', updatedAt: now };
  await f.teacher.set(paths.evals(f.id), {
    0: evaluation, 2: evaluation, 3: { views: [], updatedAt: now }, 4: commentOnly,
    5: { views: { unknown: { level: 'A' } }, updatedAt: now },
    6: { views: { knowledge: { level: 'D' } }, updatedAt: now },
    7: { comment: '時刻がない' }, 100: evaluation
  });
  assert.deepEqual(await session.loadEvals(f.teacher, f.id), { 2: evaluation, 4: commentOnly });

  await f.teacher.set(paths.evals(f.id), [null, evaluation, null, '不正な値', commentOnly]);
  assert.deepEqual(await session.loadEvals(f.teacher, f.id), { 1: evaluation, 4: commentOnly });
});

test('評価の書き込みと削除は所有者の先生だけができる', async () => {
  const f = await setup();
  await f.join();
  await f.b.signInTeacher('other@example.invalid', 'abcdef');
  const evaluation = { views: { knowledge: { level: 'A' } }, updatedAt: now };
  assert.deepEqual(await session.loadEvals(f.teacher, f.id), {});
  await session.saveEval(f.teacher, f.id, 12, evaluation);
  assert.deepEqual(await session.loadEvals(f.teacher, f.id), { 12: evaluation });
  for (const client of [f.a, f.b]) {
    await assert.rejects(session.loadEvals(client, f.id), { code: 'permission' });
    await assert.rejects(session.saveEval(client, f.id, 12, evaluation), { code: 'permission' });
    await assert.rejects(session.saveEval(client, f.id, 12, null), { code: 'permission' });
    await assert.rejects(client.set(paths.eval(f.id, 12), evaluation), { code: 'permission' });
  }
  for (const no of [0, 100, 1.5]) {
    await assert.rejects(session.saveEval(f.teacher, f.id, no, evaluation), { code: 'invalid' });
  }
  await session.saveEval(f.teacher, f.id, 12, null);
  assert.deepEqual(await session.loadEvals(f.teacher, f.id), {});
});

test('市場の指定を検査し、選べる商品と生徒の記録に使う', async () => {
  const { teacher } = await setup();
  const market = { kind: 'replay', start: '2008-01' };
  const options = { ...settings, market, random: () => 0.5 };
  await assert.rejects(session.createRoom(teacher, { ...options, market: { ...market, start: '1999-06' } }), { code: 'invalid' });
  await assert.rejects(session.createRoom(teacher, { ...options, products: ['x_union'] }), { code: 'invalid' });
  const created = await session.createRoom(teacher, { ...options, products: ['r_usd'] });
  const meta = await teacher.get(paths.meta(created.room));
  assert.deepEqual(meta.market, market);
  assert.deepEqual(meta.products, { r_usd: true });
});

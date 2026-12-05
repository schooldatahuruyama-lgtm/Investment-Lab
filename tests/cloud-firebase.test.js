// 通信先と時計を差し替えた Firebase の確認
const test = require('node:test');
const assert = require('node:assert/strict');
const cloud = require('../js/cloud.js');

const authKey = 'investlab.auth.v1';
const databaseURL = 'https://db.example.invalid';
const login = { localId: 'uid', idToken: 'first', refreshToken: 'fake+refresh', expiresIn: '3600' };
const refreshed = { user_id: 'uid', id_token: 'next', refresh_token: 'fake-next', expires_in: '3600' };
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(options = {}) {
  const values = new Map();
  const calls = [];
  const responses = [];
  let time = 1000;
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  const config = {
    apiKey: 'fake key', databaseURL, storage, now: () => time,
    fetch: async (url, init) => {
      calls.push({ url, ...init });
      assert.ok(responses.length, 'にせの応答が必要');
      const response = responses.shift();
      return typeof response === 'function' ? response() : response;
    },
    ...options
  };
  return {
    client: cloud.createFirebase(config), again: () => cloud.createFirebase(config),
    calls, responses, storage, setTime: value => { time = value; }
  };
}

test('匿名認証の通信内容と保存したログインの再利用', async () => {
  const { client, again, calls, responses, storage } = setup();
  responses.push(reply(login));
  assert.deepEqual(await client.signInAnonymously(), { uid: 'uid', teacher: false });
  assert.deepEqual(calls[0], {
    url: 'https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake%20key',
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}'
  });
  assert.deepEqual(JSON.parse(storage.getItem(authKey)), {
    uid: 'uid', teacher: false, idToken: 'first', refreshToken: 'fake+refresh', expiresAt: 3601000
  });
  const restored = again();
  assert.deepEqual(await restored.signInAnonymously(), client.currentUser());
  assert.equal(calls.length, 1);
  await restored.signOut();
  assert.equal(restored.currentUser(), null);
  assert.equal(storage.getItem(authKey), null);
});

test('先生のフラグは teachers の true で決める', async () => {
  for (const allowed of [true, null]) {
    const { client, calls, responses, storage } = setup();
    responses.push(reply(login), reply(allowed));
    assert.deepEqual(await client.signInTeacher('guide@example.invalid', 'abcdef'), {
      uid: 'uid', teacher: allowed === true
    });
    assert.match(calls[0].url, /accounts:signInWithPassword\?/);
    assert.deepEqual(JSON.parse(calls[0].body), {
      email: 'guide@example.invalid', password: 'abcdef', returnSecureToken: true
    });
    assert.equal(calls[1].url, databaseURL + '/teachers/uid.json?auth=first');
    assert.equal(JSON.parse(storage.getItem(authKey)).teacher, allowed === true);
    responses.push(reply({ ...login, localId: 'anonymous' }));
    assert.deepEqual(await client.signInAnonymously(), { uid: 'anonymous', teacher: false });
    assert.match(calls[2].url, /accounts:signUp\?/);
  }
});

test('期限の5分前に同時に呼んでもトークンを1回だけ更新する', async () => {
  const { client, calls, responses, setTime } = setup();
  responses.push(reply(login));
  await client.signInAnonymously();
  setTime(3301000);
  responses.push(reply(refreshed), reply(1), reply(2));
  assert.deepEqual(await Promise.all([client.get('a'), client.get('b')]), [1, 2]);
  const { signal, ...refreshCall } = calls[1];
  assert.equal(signal.aborted, false);
  assert.deepEqual(refreshCall, {
    url: 'https://securetoken.googleapis.com/v1/token?key=fake%20key', method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=refresh_token&refresh_token=fake%2Brefresh'
  });
  assert.deepEqual(calls.slice(2).map(call => call.url), [
    databaseURL + '/a.json?auth=next', databaseURL + '/b.json?auth=next'
  ]);
});

test('GET、PUT、PATCH、DELETE の場所と本文を組み立てる', async () => {
  const { client, calls, responses } = setup();
  responses.push(reply(login), reply(null), reply(1), reply(null), reply(null), reply(null));
  await client.signInAnonymously();
  assert.equal(await client.get('a b/イ'), null);
  await client.set('a/b', 1);
  await client.update({ 'a/b': 1, 'a/c': null });
  await client.remove('a/b');
  await client.set('a/c', null);
  assert.deepEqual(calls.slice(1).map(call => [call.method, call.url.slice(databaseURL.length), call.body]), [
    ['GET', '/a%20b/%E3%82%A4.json?auth=first', undefined],
    ['PUT', '/a/b.json?auth=first', '1'],
    ['PATCH', '/.json?auth=first', '{"a/b":1,"a/c":null}'],
    ['DELETE', '/a/b.json?auth=first', undefined],
    ['DELETE', '/a/c.json?auth=first', undefined]
  ]);
});

test('期限切れだけを1回やり直し、ほかの失敗を分類する', async () => {
  const { client, calls, responses, storage, setTime } = setup();
  const expired = reply({ error: 'Auth token is expired' }, 401);
  responses.push(reply(login), expired, reply(refreshed), reply(17), reply({}, 403), reply({}, 422),
    reply({}, 503), () => { throw new Error('切断'); });
  await client.signInAnonymously();
  assert.equal(await client.get('a'), 17);
  assert.match(calls[3].url, /auth=next$/);
  for (const code of ['permission', 'invalid', 'network', 'network']) {
    await assert.rejects(client.get('a'), { code });
  }
  responses.push(expired, reply(refreshed), expired);
  await assert.rejects(client.get('a'), { code: 'permission' });
  assert.equal(responses.length, 0);
  setTime(3601000);
  responses.push(reply({}, 400));
  await assert.rejects(client.get('a'), { code: 'auth' });
  assert.equal(storage.getItem(authKey), null);
  assert.equal(client.currentUser(), null);
});

test('設定が空のときは構成エラーを返す', async () => {
  const { client, calls } = setup({ apiKey: '' });
  assert.equal(cloud.configured({ apiKey: '', databaseURL: '' }), false);
  assert.equal(cloud.configured({ apiKey: 'fake', databaseURL: '' }), false);
  assert.equal(cloud.configured({ apiKey: '', databaseURL }), false);
  assert.equal(cloud.configured(null), false);
  assert.equal(cloud.configured(undefined), false);
  assert.equal(cloud.configured({ apiKey: 'fake', databaseURL }), true);
  const expected = { code: 'config' };
  for (const call of [
    () => client.signInAnonymously(), () => client.signInTeacher('', ''), () => client.signOut(),
    () => client.get('x'), () => client.set('x', 1), () => client.update({}), () => client.remove('x')
  ]) await assert.rejects(call(), expected);
  assert.throws(() => client.currentUser(), expected);
  let error;
  client.watch('x', assert.fail, err => { error = err; })();
  assert.equal(error.code, 'config');
  assert.equal(calls.length, 0);
});

test('配布する設定は、形が正しい', () => {
  const config = require('../js/cloud-config.js');
  assert.equal(typeof config.apiKey, 'string');
  assert.equal(typeof config.databaseURL, 'string');
  if (config.databaseURL !== '') {
    assert.equal(config.databaseURL.startsWith('https://'), true);
    assert.equal(config.databaseURL.endsWith('/'), false);
  }
});

function watchSetup(options = {}) {
  const sources = [];
  const jobs = new Map();
  let nextId = 0;
  const schedule = repeat => (callback, delay) => {
    jobs.set(++nextId, { callback, delay, repeat });
    return nextId;
  };
  const clear = id => jobs.delete(id);
  class Source {
    constructor(url) {
      this.url = url;
      this.listeners = new Map();
      this.closed = false;
      sources.push(this);
    }
    addEventListener(name, listener) { this.listeners.set(name, listener); }
    close() { this.closed = true; }
    emit(type, packet) { this.listeners.get(type)({ type, data: JSON.stringify(packet) }); }
  }
  return {
    ...setup({
      EventSource: Source, timers: {
        setTimeout: schedule(false), setInterval: schedule(true), clearTimeout: clear, clearInterval: clear
      },
      ...options
    }),
    sources, jobs,
    tick: async delay => {
      const job = [...jobs].find(([, job]) => job.delay === delay);
      assert.ok(job, '指定した待ち時間のタイマーが必要');
      const [id, { callback, repeat }] = job;
      if (!repeat) jobs.delete(id);
      callback();
      await flush();
    }
  };
}

test('ストリームの全体・一部・複数箇所を更新し、cancel で止まる', async () => {
  const { client, responses, sources, jobs } = watchSetup();
  responses.push(reply(login));
  await client.signInAnonymously();
  const values = [];
  const errors = [];
  const stop = client.watch('rooms/x', value => values.push(value), error => errors.push(error.code));
  await flush();
  const [source] = sources;
  assert.equal(source.url, databaseURL + '/rooms/x.json?auth=first');
  source.emit('put', { path: '/', data: { a: { x: 1, y: 2 } } });
  source.emit('put', { path: '/a/x', data: 3 });
  source.emit('patch', { path: '/a', data: { y: null, z: 4 } });
  source.emit('put', { path: '/', data: null });
  assert.deepEqual(values, [{ a: { x: 1, y: 2 } }, { a: { x: 3, y: 2 } }, { a: { x: 3, z: 4 } }, null]);
  source.emit('cancel');
  assert.deepEqual(errors, ['permission']);
  assert.ok(source.closed);
  assert.equal(jobs.size, 0);
  source.emit('put', { path: '/', data: 5 });
  stop();
  assert.equal(values.length, 4);
});

test('連続3回の切断で再接続から5秒ごとの確認に切り替える', async () => {
  const { client, responses, sources, tick, jobs, calls } = watchSetup();
  responses.push(reply(login));
  await client.signInAnonymously();
  const values = [];
  const stop = client.watch('a', value => values.push(value), assert.fail);
  await flush();
  sources[0].emit('error');
  responses.push(reply(refreshed));
  await tick(1000);
  assert.ok(sources[0].closed);
  assert.match(sources[1].url, /auth=next$/);
  sources[1].emit('auth_revoked');
  responses.push(reply({ ...refreshed, id_token: 'third' }));
  await tick(2000);
  responses.push(reply(1));
  sources[2].emit('error');
  await flush();
  assert.deepEqual(values, [1]);
  responses.push(reply(1), reply(2));
  await tick(5000);
  await tick(5000);
  assert.deepEqual(values, [1, 2]);
  stop();
  assert.ok(sources.every(source => source.closed));
  assert.equal(jobs.size, 0);
  assert.equal(calls.filter(call => call.method === 'GET').length, 3);
});

test('EventSource がない場合はすぐ読み、停止時は進行中の取得を中止する', async () => {
  const { client, responses, jobs, calls } = watchSetup({ EventSource: null });
  responses.push(reply(login));
  await client.signInAnonymously();
  let finish;
  responses.push(() => new Promise(resolve => { finish = resolve; }));
  const stop = client.watch('a', assert.fail, assert.fail);
  await flush();
  assert.equal(calls[1].signal.aborted, false);
  stop();
  assert.equal(calls[1].signal.aborted, true);
  finish(reply(9));
  await flush();
  assert.equal(jobs.size, 0);
});


test('監視の停止で監視だけが待っているトークン更新を中止する', async () => {
  const { client, responses, jobs, calls, sources, setTime } = watchSetup();
  responses.push(reply(login));
  await client.signInAnonymously();
  setTime(3301000);
  let finish;
  responses.push(() => new Promise(resolve => { finish = resolve; }));
  const stop = client.watch('a', assert.fail, assert.fail);
  await flush();
  assert.equal(calls[1].signal.aborted, false);
  stop();
  assert.equal(calls[1].signal.aborted, true);
  finish(reply(refreshed));
  await flush();
  assert.equal(sources.length, 0);
  assert.equal(jobs.size, 0);
});


test('監視を止めても、通常の取得が待っているトークン更新は続く', async () => {
  const { client, responses, calls, sources, setTime } = watchSetup();
  responses.push(reply(login));
  await client.signInAnonymously();
  setTime(3301000);
  let finish;
  responses.push(() => new Promise(resolve => { finish = resolve; }), reply(12));
  const stop = client.watch('a', assert.fail, assert.fail);
  const get = client.get('b');
  stop();
  assert.equal(calls[1].signal.aborted, false);
  finish(reply(refreshed));
  assert.equal(await get, 12);
  assert.equal(sources.length, 0);
  assert.equal(calls.length, 3);
});

test('先生のログアウトでストリームと再接続の待ち時間が止まる', async () => {
  const { client, responses, sources, jobs } = watchSetup();
  responses.push(reply(login), reply(true));
  await client.signInTeacher('guide@example.invalid', 'abcdef');
  const errors = [];
  client.watch('a', assert.fail, error => errors.push(error.code));
  client.watch('b', assert.fail, error => errors.push(error.code));
  await flush();
  sources[1].emit('error');
  assert.equal(jobs.size, 1);
  await client.signOut();
  assert.ok(sources.every(source => source.closed));
  assert.equal(jobs.size, 0);
  for (const source of sources) source.emit('put', { path: '/', data: 3 });
  assert.deepEqual(errors, ['auth', 'auth']);
});

test('ログアウトで進行中の定期取得を中止し、遅れた結果を捨てる', async () => {
  const { client, responses, calls, jobs } = watchSetup({ EventSource: null });
  responses.push(reply(login), reply(true));
  await client.signInTeacher('guide@example.invalid', 'abcdef');
  let finish;
  responses.push(() => new Promise(resolve => { finish = resolve; }));
  const errors = [];
  client.watch('a', assert.fail, error => errors.push(error.code));
  await flush();
  await client.signOut();
  assert.ok(calls.at(-1).signal.aborted);
  assert.equal(jobs.size, 0);
  finish(reply(9));
  await flush();
  assert.deepEqual(errors, ['auth']);
});

for (const [name, loginResponses, expectedErrors, token] of [
  ['ログイン失敗', [reply({}, 400)], [], 'next'],
  ['別 UID でのログイン', [reply({ ...login, localId: 'other' }), reply(true)], ['auth'], null],
  ['同じ UID での再ログイン', [reply({ ...login, idToken: 'renewed' }), reply(true)], [], 'renewed']
]) {
  test('定期取得がトークン更新を待っている間の' + name, async () => {
    const { client, responses, calls, jobs, tick, setTime } = watchSetup({ EventSource: null });
    responses.push(reply(login));
    await client.signInAnonymously();
    responses.push(reply(1));
    const values = [];
    const errors = [];
    const stop = client.watch('a', value => values.push(value), error => errors.push(error.code));
    await flush();
    assert.deepEqual(values, [1]);
    values.length = 0;

    setTime(3601000);
    let finish;
    responses.push(() => new Promise(resolve => { finish = resolve; }));
    await tick(5000);
    const refreshCall = calls.at(-1);
    assert.match(refreshCall.url, /securetoken\.googleapis\.com/);
    responses.push(...loginResponses);
    const signIn = client.signInTeacher('guide@example.invalid', 'abcdef');
    if (loginResponses[0].ok) await signIn;
    else await assert.rejects(signIn, { code: 'auth' });
    assert.equal(refreshCall.signal.aborted, token === null);
    assert.equal(jobs.size, token === null ? 0 : 1);

    const before = calls.length;
    if (token !== null) responses.push(reply(2));
    finish(reply(refreshed));
    await flush();
    assert.deepEqual(calls.slice(before).map(call => call.url), token === null ? [] : [
      databaseURL + '/a.json?auth=' + token
    ]);
    if (token !== null) {
      responses.push(reply(3));
      await tick(5000);
    }
    assert.deepEqual(values, token === null ? [] : [2, 3]);
    assert.deepEqual(errors, expectedErrors);
    stop();
  });
}

test('ログインに失敗してもストリームを保つ', async () => {
  const { client, responses, sources } = watchSetup();
  responses.push(reply(login), reply(true));
  await client.signInTeacher('guide@example.invalid', 'abcdef');
  const values = [];
  const stop = client.watch('a', value => values.push(value), assert.fail);
  await flush();
  responses.push(reply({}, 400), reply({}, 400));
  await assert.rejects(client.signInTeacher('guide@example.invalid', 'abcdef'), { code: 'auth' });
  await assert.rejects(client.signInAnonymously(), { code: 'auth' });
  assert.equal(sources[0].closed, false);
  sources[0].emit('put', { path: '/', data: 3 });
  assert.deepEqual(values, [3]);
  stop();
});

test('先生の確認に失敗しても匿名のログインと監視を保ち、再試行できる', async () => {
  const { client, responses, sources, storage, calls } = watchSetup();
  responses.push(reply({ ...login, localId: 'student', idToken: 'anonymous' }));
  const anonymous = await client.signInAnonymously();
  const saved = storage.getItem(authKey);
  const values = [];
  const errors = [];
  client.watch('a', value => values.push(value), error => errors.push(error.code));
  await flush();

  responses.push(reply(login), () => { throw new Error('通信エラー'); });
  await assert.rejects(client.signInTeacher('guide@example.invalid', 'abcdef'), { code: 'network' });
  assert.equal(calls.at(-1).url, databaseURL + '/teachers/uid.json?auth=first');
  assert.deepEqual(client.currentUser(), anonymous);
  assert.equal(storage.getItem(authKey), saved);
  assert.equal(sources[0].closed, false);
  sources[0].emit('put', { path: '/', data: 3 });
  assert.deepEqual(values, [3]);
  assert.deepEqual(errors, []);

  responses.push(reply(login), reply(true));
  assert.deepEqual(await client.signInTeacher('guide@example.invalid', 'abcdef'), { uid: 'uid', teacher: true });
  assert.equal(sources[0].closed, true);
  assert.deepEqual(errors, ['auth']);
});

test('三度目の auth_revoked でも定期取得の前にトークンを更新する', async () => {
  const { client, responses, sources, tick, calls } = watchSetup();
  responses.push(reply(login));
  await client.signInAnonymously();
  const values = [];
  const stop = client.watch('a', value => values.push(value), assert.fail);
  await flush();
  sources[0].emit('auth_revoked');
  responses.push(reply(refreshed));
  await tick(1000);
  sources[1].emit('auth_revoked');
  responses.push(reply({ ...refreshed, id_token: 'third' }));
  await tick(2000);
  const before = calls.length;
  responses.push(reply({ ...refreshed, id_token: 'fourth' }), reply(3));
  sources[2].emit('auth_revoked');
  await flush();
  assert.deepEqual(calls.slice(before).map(call => call.method), ['POST', 'GET']);
  assert.match(calls[before].url, /securetoken\.googleapis\.com/);
  assert.equal(calls[before + 1].url, databaseURL + '/a.json?auth=fourth');
  assert.deepEqual(values, [3]);
  stop();
});

test('UID が変わるログインで監視を止め、同じ UID の再ログインでは監視を保つ', async () => {
  const { client, responses, sources } = watchSetup();
  const errors = [];
  const watch = async () => {
    client.watch('a', assert.fail, error => errors.push(error.code));
    await flush();
  };
  responses.push(reply(login), reply(true));
  await client.signInTeacher('guide@example.invalid', 'abcdef');
  await watch();
  responses.push(reply(login), reply(true));
  await client.signInTeacher('guide@example.invalid', 'abcdef');
  assert.equal(sources[0].closed, false);
  responses.push(reply({ ...login, localId: 'student' }));
  await client.signInAnonymously();
  assert.equal(sources[0].closed, true);
  await watch();
  responses.push(reply(login), reply(true));
  await client.signInTeacher('guide@example.invalid', 'abcdef');
  assert.equal(sources[1].closed, true);
  assert.deepEqual(errors, ['auth', 'auth']);
});

test('条件つき書きこみは ETag を送り、412 なら GET からやり直す', async () => {
  const { client, calls, responses } = setup();
  const tagged = (value, etag) => ({ ...reply(value), headers: new Headers({ ETag: etag }) });
  responses.push(reply(login), tagged(1, '"one"'), reply(null, 412), tagged(3, '"three"'), reply(4));
  await client.signInAnonymously();
  const seen = [];
  assert.equal(await client.change('counter', value => {
    seen.push(value);
    return value + 1;
  }), 4);
  assert.deepEqual(seen, [1, 3]);
  assert.deepEqual(calls.slice(1).map(({ method, headers, body }) => [method, headers, body]), [
    ['GET', { 'X-Firebase-ETag': 'true' }, undefined],
    ['PUT', { 'Content-Type': 'application/json', 'if-match': '"one"' }, '2'],
    ['GET', { 'X-Firebase-ETag': 'true' }, undefined],
    ['PUT', { 'Content-Type': 'application/json', 'if-match': '"three"' }, '4']
  ]);
});

test('条件つき書きこみは 5 回競合すると network で失敗する', async () => {
  const { client, calls, responses } = setup();
  responses.push(reply(login));
  await client.signInAnonymously();
  for (let i = 0; i < 5; i++) {
    responses.push({ ...reply(i), headers: new Headers({ ETag: '"' + i + '"' }) }, reply(null, 412));
  }
  const seen = [];
  await assert.rejects(client.change('counter', value => {
    seen.push(value);
    return value + 1;
  }), { code: 'network' });
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  assert.equal(calls.length, 11);
});

test('条件つき書きこみで更新を中止したときは PUT を送らない', async () => {
  const { client, calls, responses } = setup();
  const tagged = { ...reply(1), headers: new Headers({ ETag: '"one"' }) };
  const error = new Error('中止');
  responses.push(reply(login), tagged, tagged, tagged, reply(1));
  await client.signInAnonymously();
  await assert.rejects(client.change('counter', () => { throw error; }), actual => actual === error);
  assert.equal(await client.change('counter', () => undefined), 1);
  await assert.rejects(client.change('counter', () => null), { code: 'invalid' });
  await assert.rejects(client.change('counter', () => 2), { code: 'network' });
  assert.deepEqual(calls.slice(1).map(call => call.method), ['GET', 'GET', 'GET', 'GET']);
});

test('条件つき書きこみは GET と PUT の拒否や設定不足を報告する', async () => {
  const { client, responses } = setup();
  responses.push(reply(login), reply(null, 403),
    { ...reply(1), headers: new Headers({ ETag: '"one"' }) }, reply(null, 403));
  await client.signInAnonymously();
  await assert.rejects(client.change('counter', () => 2), { code: 'permission' });
  await assert.rejects(client.change('counter', () => 2), { code: 'permission' });
  await assert.rejects(setup({ apiKey: '' }).client.change('counter', () => 2), { code: 'config' });
});

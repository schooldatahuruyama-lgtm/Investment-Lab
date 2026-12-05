const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const assess = require('../js/assess.js');
const market = require('../js/market.js');
const portfolio = require('../js/portfolio.js');
const room = require('../js/room.js');
const session = require('../js/session.js');
const teacher = require('../js/teacher.js')._test;
const { seatLossStatus } = require('../js/app.js')._test;
const { MEMO_MAX } = require('../js/config.js').ASSESS;

const id = 'X'.repeat(20);
const path = '#room/' + id;
const meta = { seed: 123, months: 12, code: 'ABC234' };
const state = portfolio.newGame({ seed: meta.seed, months: meta.months, cash: 1000000 });
const prices = market.generateMarket(meta.seed, meta.months, room.marketOptions(meta));

test('ルームの学習評価と生徒の記録を経路で読み分ける', () => {
  for (const [suffix, screen, no] of [
    ['', 'room', null], ['/eval', 'eval', null], ['/eval/7', 'evalOne', 7],
    ['/7', 'student', 7], ['/eval/0', 'evalOne', null], ['/eval/abc', 'evalOne', null],
    ['/eval/100', 'evalOne', null]
  ]) {
    assert.deepEqual(teacher.roomRoute(path + suffix), { room: id, screen, no });
  }
  assert.equal(teacher.roomRoute(path + '/eval/7/extra'), null);
});

test('評価一覧は出席番号順で、記録が読めた生徒に段階を出す', () => {
  assert.deepEqual(teacher.seatNumbers({ 10: 'uid-10', 2: 'uid-2', 3: null, 100: 'uid-100' }), [2, 10]);
  const rows = teacher.evaluationRows([
    { no: 10, state }, { no: 4, error: 'broken' }, { no: 2, error: 'empty' }
  ], { 10: { views: { knowledge: { level: 'B' } } } }, prices);
  assert.deepEqual(rows.map((row) => row.no), [2, 4, 10]);
  assert.equal(rows[0].notice, '記録がありません');
  assert.equal(rows[1].notice, '記録を読めません');
  assert.equal(rows[0].evaluation, undefined);
  assert.equal(rows[1].evaluation, undefined);
  assert.equal(rows[2].market, prices);
  const [knowledge, analysis] = rows[2].evaluation.views;
  assert.deepEqual(teacher.levelAttrs(knowledge.level, knowledge.edited), {
    class: 'level level-B level-edit', role: 'img', 'aria-label': 'B できている（先生が直した）', text: 'B'
  });
  assert.equal(teacher.levelAttrs(analysis.level, analysis.edited)['aria-label'], 'C これから');
});

test('段階を案にもどすと修正の表示と未保存の判定が消える', () => {
  const suggestion = assess.evaluate(state, prices);
  const evaluation = assess.merge(suggestion);
  const view = evaluation.views[0];
  const original = teacher.evalDraft(evaluation.views, evaluation.comment);
  const draft = teacher.evalDraft(evaluation.views, evaluation.comment);
  draft.views[view.id].level = 'B';
  assert.match(teacher.suggestionText(view, 'B'), /→ 先生が B に直した$/);
  assert.equal(teacher.draftChanged(original, draft), true);
  draft.views[view.id].level = view.suggested;
  assert.equal(teacher.suggestionText(view, view.suggested), '案: C（' + view.why + '）');
  assert.equal(teacher.draftChanged(original, draft), false);
});

test('席と記録のまとめの番号を重複なく小さい順に合わせる', () => {
  const seats = Array(11).fill(null);
  seats[2] = 'uid-2';
  seats[10] = 'uid-10';
  assert.deepEqual(teacher.seatNumbers(seats, { 2: {}, 4: {}, 5: null }), [2, 4, 10]);
  assert.deepEqual(teacher.seatNumbers(null, null), []);
});

test('学習評価に進め方と上限の月を表示する', () => {
  for (const [month, student, other] of [
    [0, '生徒が進める（まだ進められません）', '開始'],
    [4, '生徒が進める（4か月目まで進められます）', '4か月目まで'],
    [12, '生徒が進める（12か月目まで進められます）', '12か月目まで']
  ]) {
    assert.equal(teacher.evaluationMonthText({ pace: 'student', month }), student);
    for (const pace of ['teacher', 'auto']) {
      assert.equal(teacher.evaluationMonthText({ pace, month }), other);
    }
  }
});

test('段階を直さずメモだけを保存でき、201 文字のメモは拒む', () => {
  const suggestion = assess.evaluate(state, prices);
  const evaluation = assess.merge(suggestion);
  const original = teacher.evalDraft(evaluation.views, '');
  const draft = teacher.evalDraft(evaluation.views, '');
  draft.views.knowledge.memo = '授業で確認する';
  assert.equal(teacher.draftChanged(original, draft), true);
  assert.deepEqual(teacher.packEvaluation(draft, suggestion, 42, MEMO_MAX), {
    views: { knowledge: { memo: '授業で確認する' } }, updatedAt: 42
  });
  draft.views.knowledge.memo = ' '.repeat(201);
  assert.deepEqual(teacher.packEvaluation(draft, suggestion, 42, MEMO_MAX), { error: 'invalid' });
  draft.views.knowledge.memo = '';
  draft.comment = 'あ'.repeat(201);
  assert.deepEqual(teacher.packEvaluation(draft, suggestion, 42, MEMO_MAX), { error: 'invalid' });
});

test('メモの入力に利用者の文を値として設定する', () => {
  const attrs = new Map();
  const input = {
    setAttribute: (name, value) => attrs.set(name, value),
    set innerHTML(value) { assert.fail('メモを HTML として設定した: ' + value); }
  };
  global.document = { createElement: () => input };
  try {
    const memo = '<img src=x onerror=alert(1)>';
    assert.equal(teacher.evalMemo('input', '金融知識のメモ', memo, '', MEMO_MAX).value, memo);
    assert.equal(attrs.get('aria-label'), '金融知識のメモ');
    assert.equal(attrs.get('maxlength'), 200);
  } finally {
    delete global.document;
  }
});

test('CSV は参加者がいるときに、読みこんだ評価と取引から作る', () => {
  const now = Date.UTC(2026, 11, 5);
  const numbers = teacher.seatNumbers(null, { 2: {}, 3: {} });
  const rows = teacher.evaluationRows(numbers.map((no) => no === 2 ? { no, state } : { no, error: 'empty' }), {}, prices);
  for (const [kind, csv] of [['students', assess.csvStudents], ['trades', assess.csvTrades]]) {
    assert.equal(teacher.csvContent([], meta, kind, now), null);
    assert.deepEqual(teacher.csvContent(rows, meta, kind, now), {
      text: csv([rows[0]], meta), name: assess.csvName(meta, kind, now)
    });
  }
});

test('席を失ったときは meta を一度読み、ルームの有無を判断する', async () => {
  const metaPath = room.paths.meta(id);
  for (const [value, error, expected] of [
    [meta, null, 'lost'], [null, null, 'closed'], [{ closed: true }, null, 'closed'],
    [null, 'network', 'lost'], [null, 'permission', 'closed']
  ]) {
    const reads = [];
    const cloud = {
      async get(path) {
        reads.push(path);
        if (error) throw { code: error };
        return value;
      }
    };
    assert.equal(await seatLossStatus(cloud, metaPath), expected);
    assert.deepEqual(reads, [metaPath]);
  }
});

test('席の監視は空席・所有者変更・権限エラーを伝え、監視解除後は無視する', () => {
  let receive, fail, unwatch = 0, lost = 0;
  const errors = [];
  const cloud = {
    watch(path, onValue, onError) {
      assert.equal(path, room.paths.seat(id, 7));
      receive = onValue;
      fail = onError;
      return () => unwatch++;
    }
  };
  const stop = session.watchSeat(cloud, id, 7, 'own-uid', () => lost++, (error) => errors.push(error.code));
  receive('own-uid');
  fail({ code: 'network' });
  assert.equal(lost, 0);
  assert.deepEqual(errors, ['network']);
  receive(null);
  assert.equal(lost, 1);
  receive('other-uid');
  assert.equal(lost, 2);
  fail({ code: 'permission' });
  assert.equal(lost, 3);
  stop();
  receive(null);
  fail({ code: 'permission' });
  assert.equal(unwatch, 1);
  assert.equal(lost, 3);
});

test('席を失った後も meta を監視し、月を進めずルームの削除を表示する', async () => {
  const roomMeta = room.newMeta({
    ...meta, owner: 'teacher-uid', name: 'テストルーム', cash: 1000000,
    pace: 'student', month: state.month + 1, now: 0, keepUntil: 1000
  });
  const advancedMeta = { ...roomMeta, pace: 'teacher', month: roomMeta.month + 1 };
  assert.deepEqual(room.validateMeta(advancedMeta), []);
  const metaPath = room.paths.meta(id);
  const watchers = new Map();
  const reads = [];
  const adoptedMeta = [];
  const cloud = {
    currentUser: () => ({ uid: 'own-uid' }),
    async get(path) {
      reads.push(path);
      return roomMeta;
    },
    watch(path, receive) {
      watchers.set(path, receive);
      return () => watchers.delete(path);
    }
  };

  function element(tag) {
    const children = [];
    const attributes = {};
    function findAll(selector) {
      return children.flatMap((child) => {
        if (typeof child === 'string') return [];
        const matches = selector === child.tag || selector === '.' + child.className ||
          (selector === '[data-room-action]' && child.roomAction);
        return (matches ? [child] : []).concat(child.querySelectorAll(selector));
      });
    }
    return {
      tag, style: {}, after() {}, focus() {}, addEventListener() {},
      appendChild(child) { children.push(child); },
      replaceChildren(...next) { children.splice(0, children.length, ...next); },
      setAttribute(name, value) { attributes[name] = value; },
      get disabled() { return 'disabled' in attributes; },
      set disabled(value) { if (value) attributes.disabled = ''; else delete attributes.disabled; },
      get roomAction() { return 'data-room-action' in attributes; },
      querySelectorAll: findAll,
      querySelector(selector) { return findAll(selector)[0]; },
      get text() { return this.textContent || children.map((child) => child.text ?? child).join(''); }
    };
  }
  const appRoot = element('div');
  const source = readFileSync(require.resolve('../js/app.js'), 'utf8');
  runInNewContext(source, {
    InvestLab: {
      config: require('../js/config.js'), data: require('../js/data.js'), portfolio, room, market,
      life: require('../js/life.js'), format: require('../js/format.js'), chart: { renderLine() {}, renderStack() {} },
      cloud: { configured: () => true, createFirebase: () => cloud },
      session: {
        ...session,
        resume: async () => ({ room: id, no: 7, meta: roomMeta, state: { ...state, tutorialDone: true } }),
        createSync: () => ({
          memoryOnly: () => false,
          latest: (current) => current,
          setMeta(next) { adoptedMeta.push(next); return true; }
        })
      }
    },
    navigator: {}, location: { search: '' }, URLSearchParams,
    document: {
      createElement: element, createTextNode: (value) => value, getElementById: () => appRoot,
      addEventListener() {}, querySelector: appRoot.querySelector, querySelectorAll: appRoot.querySelectorAll
    },
    addEventListener() {}, scrollTo() {}, setInterval() {}
  });
  await new Promise(setImmediate);

  const control = () => appRoot.querySelector('[data-room-action]');
  const notice = () => appRoot.querySelector('.app-notices').text;
  const clock = () => appRoot.querySelector('.clock').text;
  const initialClock = clock();
  assert.equal(control().disabled, false);

  watchers.get(room.paths.seat(id, 7))(null);
  await new Promise(setImmediate);
  assert.deepEqual(reads, [metaPath]);
  assert.match(notice(), /先生が席を空けました/);
  assert.equal(control().disabled, true);

  assert.ok(watchers.has(metaPath), '席を失ったあとも meta の監視を続ける');
  watchers.get(metaPath)(advancedMeta);
  assert.match(notice(), /先生が席を空けました/);
  assert.deepEqual(adoptedMeta, []);
  assert.equal(clock(), initialClock);
  assert.equal(control().disabled, true);

  watchers.get(metaPath)(null);
  assert.match(notice(), /この授業ルームは、もう使えません/);
  assert.equal(control().disabled, true);
});

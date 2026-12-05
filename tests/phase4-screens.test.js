const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const config = require('../js/config.js');
const dataset = require('../js/dataset.js');
const portfolio = require('../js/portfolio.js');
const market = require('../js/market.js');
const session = require('../js/session.js');
const room = require('../js/room.js');
const cloud = require('../js/cloud.js');
const store = require('../js/store.js');

const replay = { kind: 'replay', start: '2008-01' };
const productName = '<img onerror=bad()>';
const csv = '年月,' + productName + '\n' + Array.from({ length: 49 }, (_, i) =>
  dataset.ymAdd(replay.start, i - 12) + ',100').join('\n');
const settings = { seed: 123, months: 36, cash: 1000000 };

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
}

function element(tag) {
  const attributes = {};
  const listeners = new Map();
  const children = [];
  let text = '';
  function matches(node, selector) {
    if (selector.startsWith('.')) return node.className?.split(' ').includes(selector.slice(1));
    const [, tag, attr, value, checked] = /^(\w+)?(?:\[([\w-]+)(?:="([^"]+)")?\])?(:checked)?$/.exec(selector);
    return (!tag || node.tag === tag) && (!attr || (value === undefined
      ? node.hasAttribute(attr) : node.getAttribute(attr) === value)) && (!checked || node.checked);
  }
  return {
    tag, style: {}, value: '', isConnected: true,
    focus() {}, after() {},
    getAttribute: (name) => attributes[name],
    hasAttribute: (name) => name in attributes,
    setAttribute(name, value) {
      attributes[name] = value;
      if (['name', 'value', 'type'].includes(name)) this[name] = String(value);
      if (['disabled', 'checked', 'hidden'].includes(name)) this[name] = true;
    },
    addEventListener(name, listener) { listeners.set(name, listener); },
    fire(name, target = this) {
      return listeners.get(name)?.({ target, currentTarget: this, preventDefault() {} });
    },
    appendChild(child) { children.push(child); if (typeof child !== 'string') child.parentElement = this; },
    replaceChildren(...next) {
      children.length = 0;
      text = '';
      next.forEach((child) => this.appendChild(child));
    },
    get textContent() { return text + children.map((child) => child.textContent ?? child).join(''); },
    set textContent(value) { children.length = 0; text = String(value); },
    set innerHTML(value) { assert.equal(tag, 'span'); assert.match(value, /^<svg viewBox=/); },
    querySelectorAll(selector) {
      return children.flatMap((child) => typeof child === 'string' ? [] :
        (matches(child, selector) ? [child] : []).concat(child.querySelectorAll(selector)));
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
    get elements() {
      return ['input', 'button', 'textarea', 'fieldset'].flatMap((type) => this.querySelectorAll(type));
    }
  };
}

function screen(script, options = {}) {
  const appRoot = element('div');
  const localStorage = options.localStorage || storage();
  const context = {
    InvestLab: Object.fromEntries(['config', 'data', 'dataset', 'format', 'portfolio', 'market', 'session',
      'room', 'cloud', 'life', 'assess', 'store', 'rng'].map((id) => [id, require('../js/' + id + '.js')])),
    document: {
      createElement: element, createTextNode: (value) => value, getElementById: () => appRoot,
      addEventListener() {}, querySelector: appRoot.querySelector.bind(appRoot),
      querySelectorAll: appRoot.querySelectorAll.bind(appRoot)
    },
    localStorage, sessionStorage: storage(), navigator: {}, location: { search: '', hash: '' }, URLSearchParams,
    FormData: class {
      constructor(form) {
        this.fields = form.elements.filter((el) => el.name && !el.disabled &&
          (!['radio', 'checkbox'].includes(el.type) || el.checked));
      }
      get(name) { return this.getAll(name)[0]; }
      getAll(name) { return this.fields.filter((el) => el.name === name).map((el) => el.value); }
    },
    addEventListener() {}, setInterval() {}, scrollTo() {}, setTimeout, clearTimeout
  };
  Object.assign(context, options.globals);
  Object.assign(context.InvestLab, { chart: { renderLine() {}, renderStack() {} } }, options.modules);
  const filename = require.resolve('../js/' + script + '.js');
  let source = readFileSync(filename, 'utf8');
  if (script === 'teacher') {
    source = source.replace(/  if \(!location.hash && cloud && cloud.currentUser\(\) && cloud.currentUser\(\).teacher\) void openRooms\(\);\n  else void route\(\);/,
      '  app.replaceChildren(createForm());');
  }
  runInNewContext(source, context, { filename });
  return { root: appRoot, localStorage };
}

function button(root, label) {
  const control = root.querySelectorAll('button').find((el) => el.textContent === label);
  assert.ok(control, label);
  return control;
}

function select(root, name, value) {
  const inputs = root.querySelectorAll('input[name="' + name + '"]');
  const selected = inputs.find((input) => input.value === value);
  assert.ok(selected && !selected.disabled, value);
  inputs.forEach((input) => { input.checked = input === selected; });
  selected.parentElement.parentElement.parentElement.fire('change', selected);
}

test('架空市場の画面には年月・出どころ・ニュースの印が出ない', () => {
  const localStorage = storage();
  store.create(localStorage).save({ ...portfolio.newGame(settings), tutorialDone: true });
  const { root } = screen('app', { localStorage });
  assert.equal(root.querySelector('.source-note'), null);
  assert.equal(root.querySelector('.badge-fiction'), null);
  assert.equal(root.querySelector('.badge-real'), null);
  assert.equal(root.querySelector('.clock').textContent, '0か月目/ 全36か月');
});

test('過去再現の帯とニュースに年月と印が出る', () => {
  const localStorage = storage();
  let state = { ...portfolio.newGame({ ...settings, market: replay }), tutorialDone: true };
  const prices = market.generateMarket(state.seed, state.months, market.optionsFor(state));
  for (let i = 0; i < 8; i++) state = portfolio.advance(state, prices);
  store.create(localStorage).save(state);
  const { root } = screen('app', { localStorage });
  assert.match(root.querySelector('.clock').textContent, /・2008年9月/);
  assert.match(root.querySelector('.news-item').parentElement.textContent, /実際のできごと2008年9月/);
  button(root, 'ニュース').fire('click');
  while (!root.querySelector('.badge-fiction') && root.querySelectorAll('button').some((el) => el.textContent === 'もっと前のニュースを見る')) {
    button(root, 'もっと前のニュースを見る').fire('click');
  }
  for (const item of root.querySelectorAll('.news-item')) {
    if (item.querySelector('.badge-real')) assert.equal(item.querySelector('.chip'), null);
    if (item.querySelector('.badge-fiction')) assert.ok(item.querySelector('.chip'));
  }
  assert.ok(root.querySelector('.badge-fiction'));
  button(root, 'マーケット').fire('click');
  assert.match(root.querySelector('.badge-real').textContent, /実際の記録/);
  assert.match(root.querySelector('.product-source').textContent, /2008年9月.*月の最後の営業日/);
});

test('60か月で2021-07をえらべて、範囲外の時期は理由とともに無効になる', () => {
  config.REPLAY.push({ start: '2099-01', label: '範囲外' });
  try {
    const { root, localStorage } = screen('app');
    select(root, 'period', '60');
    select(root, 'market', 'replay');
    const invalid = root.querySelector('input[value="2099-01"]');
    assert.equal(invalid.disabled, true);
    assert.match(invalid.parentElement.textContent, /記録の範囲に入りません/);
    select(root, 'replay', '2021-07');
    return button(root, 'はじめる').fire('click').then(() => {
      assert.equal(store.create(localStorage).load().state.market.start, '2021-07');
    });
  } finally {
    config.REPLAY.pop();
  }
});

test('現実市場は待機中の二重開始を防ぎ、取得の成否に応じた終点からはじめる', async () => {
  const end = dataset.ymAdd(dataset.bundledEnd, 1);
  const extra = { start: end, end, USD: [140], EUR: [160], AUD: [100] };
  for (const outcome of ['none', 'failure', 'success']) {
    let release;
    let calls = 0;
    const original = dataset.fetchExtra;
    dataset.fetchExtra = (fetch, today) => {
      calls++;
      assert.equal(typeof fetch, 'function');
      assert.ok(Number.isFinite(today.getTime()));
      if (outcome === 'failure') throw new Error('network');
      return new Promise((resolve) => { release = resolve; });
    };
    try {
      const { root, localStorage } = screen('app', { globals: { fetch() {} } });
      select(root, 'market', 'real');
      const start = button(root, 'はじめる');
      const pending = start.fire('click');
      if (outcome !== 'failure') {
        assert.equal(start.disabled, true);
        assert.equal(start.textContent, '記録をたしかめています…');
        await start.fire('click');
        release(outcome === 'success' ? extra : null);
      }
      await pending;
      assert.equal(calls, 1);
      const spec = store.create(localStorage).load().state.market;
      assert.equal(spec.start, dataset.ymAdd(outcome === 'success' ? end : dataset.bundledEnd, -36));
      assert.deepEqual(spec.extra, outcome === 'success' ? extra : undefined);
    } finally {
      dataset.fetchExtra = original;
    }
  }
});

test('為替の応答が遅いときは5秒で打ち切り、同梱の記録ではじめる', async (t) => {
  const today = new Date(dataset.ymAdd(dataset.bundledEnd, 2) + '-05T00:00:00Z');
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: today });
  const signals = [];
  const { root, localStorage } = screen('app', {
    globals: { fetch(_url, { signal }) { signals.push(signal); return new Promise(() => {}); } }
  });
  select(root, 'market', 'real');
  const start = button(root, 'はじめる');
  const pending = start.fire('click');
  t.mock.timers.tick(4999);
  assert.equal(start.disabled, true);
  assert.ok(signals.length && signals.every((signal) => !signal.aborted));
  t.mock.timers.tick(1);
  await pending;
  assert.ok(signals.every((signal) => signal.aborted));
  assert.equal(store.create(localStorage).load().state.market.start, dataset.latestStart(36));
});

test('先生のCSVは未確認なら止め、行番号つきでエラーを出し、商品名を文字として表示する', async () => {
  let created;
  const { root } = screen('teacher', {
    modules: { session: { ...session, async createRoom(_cloud, options) { created = options; return { room: 'test' }; } } }
  });
  const form = root.querySelector('form');
  const input = form.querySelector('input[name="name"]');
  input.value = '練習';
  select(form, 'market', 'replay');
  assert.match(form.textContent, /2007年1月 から 2011年1月/);
  assert.match(form.textContent, /小数は四捨五入して、円の整数にします。/);
  const box = form.querySelector('.csv-box');
  box.value = csv;
  await form.fire('submit');
  assert.equal(created, undefined);
  assert.match(form.textContent, /先に「たしかめる」を押してください/);
  box.value = csv.replace(',100', ',0');
  button(form, 'たしかめる').fire('click');
  assert.match(form.querySelectorAll('[role="alert"]').find((el) => !el.hidden).textContent, /2 行目/);
  box.value = csv;
  button(form, 'たしかめる').fire('click');
  assert.match(form.textContent, /1 つの商品・49 か月分を読みとりました/);
  assert.ok(form.querySelectorAll('span').some((el) => el.textContent === productName));
  assert.equal(form.querySelector('img'), null);
  await form.fire('submit');
  assert.equal(created.market.custom[0].name, productName);
  assert.ok(created.products.includes('c1'));
  select(form, 'market', 'fiction');
  assert.equal(form.querySelector('input[value="c1"]'), null);
  assert.doesNotMatch(form.textContent, /読みとりました/);
});

test('先生の現実市場は追加取得で期間が変わったCSVを再確認し、権限エラーには決まりの案内を出す', async () => {
  let calls = 0;
  let created;
  const end = dataset.ymAdd(dataset.bundledEnd, 1);
  const extra = { start: end, end, USD: [140], EUR: [160], AUD: [100] };
  function pricesFor(start) {
    return '年月,指数\n' + Array.from({ length: 49 }, (_, i) => dataset.ymAdd(start, i - 12) + ',100').join('\n');
  }
  const { root } = screen('teacher', {
    modules: {
      dataset: { ...dataset, async fetchLatestSpec(_root, months) { calls++; return dataset.latestSpec(months, extra); } },
      session: { ...session, async createRoom(_cloud, options) {
        created = options;
        throw Object.assign(new Error(), { code: 'permission' });
      } }
    }
  });
  const form = root.querySelector('form');
  form.querySelector('input[name="name"]').value = '練習';
  select(form, 'market', 'real');
  const box = form.querySelector('.csv-box');
  box.value = pricesFor(dataset.latestStart(36));
  button(form, 'たしかめる').fire('click');
  await form.fire('submit');
  assert.equal(calls, 1);
  assert.equal(created, undefined);
  assert.match(form.textContent, /必要な月の範囲が変わりました/);
  assert.equal(form.querySelector('input[value="c1"]'), null);
  box.value = pricesFor(dataset.latestStart(36, extra));
  button(form, 'たしかめる').fire('click');
  await form.fire('submit');
  assert.equal(calls, 2);
  assert.deepEqual(created.market.extra, extra);
  assert.equal(created.market.custom[0].name, '指数');
  assert.match(form.textContent, /Firebase の決まりを新しくする必要があります/);
});

test('市場つきのメモリルームに参加し、外部通信なしで記録の商品を購入できる', async () => {
  const db = storage();
  const teacher = cloud.createMemory({ storage: db, authStorage: storage(), random: () => 0.1 });
  const student = cloud.createMemory({
    storage: db, authStorage: storage(), random: () => 0.2,
    timers: { setInterval() {}, clearInterval() {} }
  });
  await teacher.signInTeacher('guide@example.invalid', 'demo-pass');
  const spec = { ...replay, custom: dataset.parseCsv(csv, replay.start, 36).custom };
  const created = await session.createRoom(teacher, { ...settings, name: '練習', keep: '1m', market: spec, random: () => 0 });
  let calls = 0;
  const { root, localStorage } = screen('app', {
    globals: { fetch() { calls++; } },
    modules: { cloud: { configured: () => true, createFirebase: () => student } }
  });
  await new Promise(setImmediate);
  const form = root.querySelector('form');
  form.querySelector('.input-code').value = created.meta.code;
  form.querySelector('.input-no').value = '7';
  await form.fire('submit');
  assert.match(root.querySelector('.room-strip').textContent, /過去の再現（2008年1月から）/);
  let state = (await session.resume(student, { storage: localStorage })).state;
  const prices = market.generateMarket(state.seed, state.months, room.marketOptions(created.meta));
  for (const productId of ['r_usd', 'c1']) {
    const result = portfolio.buy(state, prices, { productId, qty: 1, reasons: ['news'] });
    assert.equal(result.ok, true);
    state = result.state;
  }
  assert.equal(calls, 0);
});

test('人生設計と過去再現を組み合わせた家計の記録に年月が出る', () => {
  let state = portfolio.newGame({ ...settings, market: replay, mode: 'life' });
  state = portfolio.advance(state, market.generateMarket(state.seed, state.months, market.optionsFor(state)));
  const localStorage = storage();
  store.create(localStorage).save({ ...state, tutorialDone: true });
  const { root } = screen('app', { localStorage });
  button(root, '記録').fire('click');
  assert.match(root.querySelector('[aria-label="家計の記録"]').textContent, /1か月目・2008年2月/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync, statSync } = require('node:fs');
const path = require('node:path');
const { runInNewContext } = require('node:vm');
const { VERSION, PRECACHE, isAppEntry } = require('../sw.js');
const { shouldReloadOnUpdate } = require('../js/format.js');

const root = path.resolve(__dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const isFile = (file) => statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile();

test('VERSION に事前キャッシュの現在のハッシュが入っている', async () => {
  const { stampHash } = await import('../tools/release-stamp.mjs');
  assert.match(VERSION, /^\d{4}-\d{2}-\d{2}-[0-9a-f]{10}$/);
  assert.equal(VERSION.slice(-10), stampHash(root, PRECACHE).slice(0, 10), 'npm run stamp を実行する');
});

test('install は事前キャッシュの完了後に skipWaiting を無条件で 1 回呼ぶ', () => {
  const worker = read('sw.js');
  const install = worker.match(/self\.addEventListener\('install',[\s\S]*?^  \}\);/m)?.[0];
  assert.ok(install);
  assert.equal([...worker.matchAll(/\bskipWaiting\s*\(/g)].length, 1);
  assert.match(install, /\.then\(\(cache\) => cache\.addAll\([^\n]+\)\)\s*\.then\(\(\) => self\.skipWaiting\(\)\)/);
});

test('更新時は操作前に限り、前回の読み込み直しから 10 秒を超えたら読み込み直す', () => {
  const state = { hadController: true, interacted: false, lastReload: null, now: 20000 };
  assert.equal(shouldReloadOnUpdate(state), true);
  assert.equal(shouldReloadOnUpdate({ ...state, hadController: false }), false);
  assert.equal(shouldReloadOnUpdate({ ...state, interacted: true }), false);
  for (const lastReload of [20000, 10001, 10000, 20001]) {
    assert.equal(shouldReloadOnUpdate({ ...state, lastReload }), false, String(lastReload));
  }
  for (const lastReload of [9999, NaN, '15000']) {
    assert.equal(shouldReloadOnUpdate({ ...state, lastReload }), true, String(lastReload));
  }
});

test('生徒と先生のページは controllerchange で共通の読み込み直し判定を使う', () => {
  for (const file of ['js/app.js', 'js/teacher.js']) {
    assert.match(read(file), /serviceWorker\.addEventListener\('controllerchange',[\s\S]*?\.shouldReloadOnUpdate\(/, file);
  }
});

test('スコープ直下の入口だけをアプリのページとして扱う', () => {
  const scope = 'https://x.github.io/Investment-Lab/';
  for (const file of ['', 'index.html', '?a=1', 'index.html#x', 'teacher.html?demo=1#rooms']) {
    const url = new URL(file, scope);
    assert.equal(isAppEntry(url, scope), true, url.href);
  }
  for (const file of ['docs/mockups/phase1-mockup.html', 'docs/', '/other/', 'index.html.bak',
    'https://other.github.io/Investment-Lab/', 'https://other.github.io/Investment-Lab/teacher.html']) {
    const url = new URL(file, scope);
    assert.equal(isAppEntry(url, scope), false, url.href);
  }
});

test('キャッシュへの書きこみは install とフォントの保存だけで行う', () => {
  const worker = read('sw.js');
  const fontFunction = worker.match(/^async function cacheFont\([^\n]+\n[\s\S]*?^}/m)?.[0];
  const install = worker.match(/self\.addEventListener\('install',[\s\S]*?^  \}\);/m)?.[0];
  assert.ok(fontFunction);
  assert.ok(install);
  assert.match(fontFunction, /cache\.put\(/);
  assert.match(install, /caches\.open\(CACHE_NAME\)[\s\S]*?cache\.addAll\(/);
  assert.doesNotMatch(worker.replace(fontFunction, '').replace(install, ''), /\.\s*(?:put|addAll)\s*\(|\bcache\.add\s*\(/,
    'キャッシュの書きこみ箇所を確認する');
});

test('事前キャッシュのファイルが存在する', () => {
  assert.ok(PRECACHE.includes('./'));
  for (const file of PRECACHE.filter((file) => file !== './')) {
    assert.ok(isFile(file), file);
  }
});

test('index.html が読むスクリプト、CSS、マニフェスト、アイコンを事前キャッシュする', () => {
  const html = read('index.html');
  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)];
  const links = [...html.matchAll(/<link\s+rel="(stylesheet|manifest|icon)"\s+href="([^"]+)"/g)];
  assert.ok(scripts.length > 0);
  for (const rel of ['stylesheet', 'manifest', 'icon']) {
    assert.ok(links.some((link) => link[1] === rel), rel);
  }
  assert.ok(PRECACHE.includes('index.html'));
  for (const file of [...scripts.map((script) => script[1]), ...links.map((link) => link[2])]) {
    assert.ok(PRECACHE.includes(file), file);
  }
});

test('事前キャッシュは重複のない相対パスで、フォントファイルを含まない', () => {
  assert.equal(new Set(PRECACHE).size, PRECACHE.length);
  assert.ok(PRECACHE.includes('assets/fonts/needed.json'));
  for (const file of PRECACHE) {
    assert.doesNotMatch(file, /^\/|http|\.woff2$/i);
  }
});

test('フォント一覧は現在の HTML と JavaScript から作った結果と一致する', async () => {
  const { neededFiles } = await import('../tools/font-list.mjs');
  const scripts = readdirSync(path.join(root, 'js'), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'));
  const texts = [read('index.html'), ...scripts.map((entry) => read('js/' + entry.name))];
  const files = neededFiles(texts, read('css/fonts.css'));
  assert.equal(read('assets/fonts/needed.json'), JSON.stringify({ files }) + '\n');
});

test('フォント一覧は存在するファイルだけを含み、両方の太さを全体より少ない数で保存する', () => {
  const { files } = JSON.parse(read('assets/fonts/needed.json'));
  assert.equal(new Set(files).size, files.length);
  for (const file of files) assert.ok(isFile(file), file);
  for (const weight of [400, 700]) {
    assert.ok(files.some((file) => file.endsWith(`-${weight}-normal.woff2`)));
  }
  const allFonts = readdirSync(path.join(root, 'assets/fonts'))
    .filter((file) => file.endsWith('.woff2'));
  assert.ok(files.length < allFonts.length);
});

test('選択ボタンの枠は .choice の直下の span だけに付ける', () => {
  function choiceBorders(css) {
    let descendantBorder = false;
    let directBorder = false;
    const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '');
    // @media の内側も含め、入れ子のない宣言ブロックを順に読む。
    for (const [, selectorList, declarations] of uncommented.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = selectorList.split(',').map((selector) =>
        selector.trim().replace(/\s+/g, ' ').replace(/\s*>\s*/g, ' > '));
      if (selectors.includes('.choice span') &&
          /(?:^|;)\s*border(?!-(?:radius|color)\s*:)(?:-[\w-]+)?\s*:/i.test(declarations)) {
        descendantBorder = true;
      }
      if (selectors.includes('.choice > span') && /(?:^|;)\s*border\s*:/i.test(declarations)) {
        directBorder = true;
      }
    }
    return { descendantBorder, directBorder };
  }

  assert.equal(choiceBorders('.choice span { border: 1px solid red; }').descendantBorder, true);
  assert.equal(choiceBorders('.choice span { color: red }').descendantBorder, false);
  assert.equal(choiceBorders('.choice > span { border: 1px solid #000 }').directBorder, true);
  assert.equal(choiceBorders('.a, .choice span { border: 0 }').descendantBorder, true);
  assert.equal(choiceBorders('.choice span { border-radius: 2px; border-color: red }').descendantBorder, false);
  assert.deepEqual(choiceBorders(`
    /* .choice span { border: 0 } */
    @media (min-width: 700px) {
      .choice  span { color: red; border-top: 0 }
      .choice>span { color: red; border: 1px solid #000 }
    }
  `), { descendantBorder: true, directBorder: true });
  assert.equal(choiceBorders('/* .choice span { border: 0 } */').descendantBorder, false);

  const { descendantBorder, directBorder } = choiceBorders(read('css/app.css'));
  assert.equal(descendantBorder, false, '.choice span に枠の宣言がある');
  assert.equal(directBorder, true, '.choice > span に border の宣言がない');
});

test('必要なフォントを単一、区間、ワイルドカードの Unicode 範囲から選ぶ', async () => {
  const { neededFiles } = await import('../tools/font-list.mjs');
  const css = `
    @font-face { src: url(../assets/fonts/single.woff2); unicode-range: U+3042; }
    @font-face { src: url('../assets/fonts/range.woff2'); unicode-range: U+3040-309F; }
    @font-face { src: url("../assets/fonts/wildcard.woff2"); unicode-range: U+30??; }
    @font-face { src: url(../assets/fonts/ascii.woff2); unicode-range: U+0020-007E; }
    @font-face { src: url(../assets/fonts/amount.woff2); unicode-range: U+5186, U+FF19; }
  `;
  const required = ['assets/fonts/amount.woff2', 'assets/fonts/ascii.woff2'];
  assert.deepEqual(neededFiles(['あ'], css), [
    ...required, 'assets/fonts/range.woff2', 'assets/fonts/single.woff2', 'assets/fonts/wildcard.woff2'
  ]);
  assert.deepEqual(neededFiles(['ア'], css), [...required, 'assets/fonts/wildcard.woff2']);
  assert.deepEqual(neededFiles(['ㇰ'], css), required);
  assert.deepEqual(neededFiles([''], css), required);
});

test('マニフェストの起動 URL とスコープは相対パスで、アイコンが存在する', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.ok(isFile(manifest.icons[0].src), manifest.icons[0].src);
});

test('フォント CSS が参照するファイルはすべて assets/fonts/ に存在する', () => {
  const urls = [...read('css/fonts.css').matchAll(/url\(\s*['"]?([^'"\s)]+)['"]?\s*\)/g)];
  assert.ok(urls.length > 0);
  for (const [, url] of urls) {
    const file = path.posix.join('css', url);
    assert.ok(file.startsWith('assets/fonts/'), file);
    assert.ok(isFile(file), file);
  }
});

test('先生のページと Phase 2a のスクリプトを事前キャッシュする', () => {
  for (const file of ['teacher.html', 'js/cloud-config.js', 'js/room.js', 'js/cloud.js', 'js/session.js', 'js/teacher.js']) {
    assert.ok(PRECACHE.includes(file), file);
  }
  for (const [, file] of read('teacher.html').matchAll(/<script src="([^"]+)"/g)) {
    assert.ok(PRECACHE.includes(file), file);
  }
});

test('オフラインの先生のページには先生の HTML を返し、他のホストは扱わない', async () => {
  const scope = 'https://x.github.io/Investment-Lab/';
  const pages = new Map(['index.html', 'teacher.html'].map((file) => [scope + file, read(file)]));
  const handlers = {};
  runInNewContext(read('sw.js'), {
    URL,
    self: {
      registration: { scope },
      addEventListener: (type, handler) => { handlers[type] = handler; }
    },
    caches: { open: async () => ({ match: (url) => pages.get(url) }) },
    fetch: () => assert.fail('オフラインでは通信できない')
  });
  function navigation(url) {
    let response;
    handlers.fetch({
      request: { url, method: 'GET', mode: 'navigate' },
      respondWith: (value) => { response = value; }
    });
    return response;
  }
  assert.equal(await navigation(scope + 'teacher.html?demo=1#rooms'), read('teacher.html'));
  assert.equal(await navigation(scope + '?demo=1'), read('index.html'));
  assert.equal(navigation('https://other.github.io/Investment-Lab/teacher.html'), undefined);
});

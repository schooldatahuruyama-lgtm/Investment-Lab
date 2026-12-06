const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const css = read('css/app.css');
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)];
const rootRule = rules.find(([, selector]) => selector.trim() === ':root');
const variables = Object.fromEntries([...rootRule[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)]
  .map(([, name, value]) => [name, value.trim()]));

test(':root にデザインの色が指定されている', () => {
  const colors = {
    '--bg': '#f6f9fc',
    '--ink': '#0d253d',
    '--sub': '#55647c',
    '--line': '#e3e8ee',
    '--line-input': '#7c93b0',
    '--accent': '#533afd',
    '--accent-deep': '#4434d4',
    '--accent-soft': '#eeecff',
    '--navy': '#1c1e54',
    '--up': '#c2302b',
    '--down': '#1c5fc0',
  };
  for (const [name, value] of Object.entries(colors)) {
    assert.equal(variables[name], value, name);
  }
});

test('CSS・ページ・マニフェスト・アイコンに以前の藍色が残っていない', () => {
  for (const file of ['css/app.css', 'index.html', 'teacher.html', 'manifest.webmanifest', 'assets/icon.svg']) {
    assert.doesNotMatch(read(file), /#(?:1f3f8f|1f3d8f)/i, file);
  }
});

test('ボタンの角は 9999px', () => {
  assert.ok(rules.some(([, selector, declarations]) =>
    selector.trim() === '.btn' && /\bborder-radius:\s*9999px\s*;/.test(declarations)));
});

test('使えないボタンには不透明度を指定しない', () => {
  const disabledRules = rules.filter(([, selector]) =>
    selector.split(',').some((part) => part.trim() === '.btn:disabled'));
  assert.ok(disabledRules.length > 0);
  for (const [, , declarations] of disabledRules) {
    assert.doesNotMatch(declarations, /(?:^|;)\s*opacity\s*:/i);
  }
});

test('えらんだ選択肢のふちと文字にデザインの色が指定されている', () => {
  for (const name of ['.choice input:checked + span', '.check input:checked + span', '.reason:has(input:checked)']) {
    assert.ok(rules.some(([, selector, declarations]) =>
      selector.split(',').some((part) => part.trim() === name)
      && /(?:^|;)\s*border-color:\s*var\(--accent\)\s*;/.test(declarations)
      && /(?:^|;)\s*color:\s*var\(--accent-deep\)\s*;/.test(declarations)), name);
  }
});

test('キーボードのフォーカスに藍色の輪が出る', () => {
  assert.ok(rules.some(([, selector, declarations]) =>
    selector.includes(':focus-visible') && /\boutline:\s*3px solid var\(--accent\)\s*;/.test(declarations)));
});

test('hidden の付いた吹き出し・入力欄・ボタンは表示しない', () => {
  for (const name of ['.chart-tip[hidden]', '.field[hidden]', '.setup button[hidden]']) {
    assert.ok(rules.some(([, selector, declarations]) =>
      selector.split(',').some((part) => part.trim() === name) && /\bdisplay:\s*none\s*;/.test(declarations)), name);
  }
});

test('文字の太さは 400 と 700', () => {
  assert.doesNotMatch(css, /\bfont-weight:\s*(?:300|500|600)\b/i);
});

test('px 指定の文字はグラフの印を除き 15px 以上', () => {
  for (const [, selector, declarations] of rules) {
    for (const [, size] of declarations.matchAll(/\bfont-size:\s*([\d.]+)px\b/g)) {
      if (selector.trim() === '.chart-mark-text' && Number(size) === 13) continue;
      assert.ok(Number(size) >= 15, `${selector.trim()} の ${size}px`);
    }
  }
});

test('グラデーション・アニメーション・外部の読みこみがない', () => {
  assert.doesNotMatch(css, /gradient|@keyframes|animation/i);
  for (const [, url] of css.matchAll(/\burl\(\s*['"]?([^'")\s]+)/gi)) {
    assert.match(url, /^data:/i);
  }
});

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [red, green, blue] = hex.slice(1).match(/../g).map((value) => {
    const channel = parseInt(value, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

test('文字と背景、入力欄のふちと背景のコントラスト比を満たす', () => {
  const pairs = [
    ['--ink', '--card', 4.5],
    ['--sub', '--bg', 4.5],
    ['--sub', '--line', 4.5],
    ['--accent', '--card', 4.5],
    ['--accent-deep', '--accent-soft', 4.5],
    ['--card', '--navy', 4.5],
    ['--line-input', '--card', 3],
  ];
  for (const [foreground, background, minimum] of pairs) {
    const a = luminance(variables[foreground]);
    const b = luminance(variables[background]);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    assert.ok(ratio >= minimum, `${foreground} / ${background}: ${ratio.toFixed(2)} < ${minimum}`);
  }
});

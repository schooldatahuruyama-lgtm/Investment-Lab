const test = require('node:test');
const assert = require('node:assert/strict');
const { scale, linePath, shortYen, tickLabels, textWidth, leftMargin, fitLabel, topMargin, baselineLabelY, renderLine } = require('../js/chart.js');

test('目盛りは有限の値で昇順に並び、データの範囲をおおう', () => {
  const { ticks } = scale([1000000, 1004000], 120);
  assert.ok(ticks.every(Number.isFinite));
  assert.ok(ticks.every((tick, i) => i === 0 || tick > ticks[i - 1]));
  assert.ok(ticks[0] <= 1000000);
  assert.ok(ticks.at(-1) >= 1004000);
});

test('値がすべて同じでも空でも目盛りと座標を計算できる', () => {
  for (const values of [[0, 0], [1000000, 1000000], []]) {
    const sc = scale(values, 120);
    assert.ok(sc.max > sc.min);
    assert.ok(Number.isFinite(sc.y(values[0] ?? 0)));
  }
});

test('点が 1 つでも有効な座標でパスを作る', () => {
  assert.match(linePath([1000000], 180, 120), /^M90\.0 \d+\.\d$/);
});

test('金額を目盛り用の短い文字列にする', () => {
  assert.equal(shortYen(1004000), '100.4万');
  assert.equal(shortYen(2500), '2,500');
  assert.equal(shortYen(120000000000), '1,200億');
  assert.equal(shortYen(1000000000000), '1兆');
  assert.equal(shortYen(-1250000000000), '-1.25兆');
  assert.deepEqual(tickLabels([1000000000000, 1000100000000]), ['1兆', '1.0001兆']);
});

test('目盛りの文字幅を半角とそれ以外に分けて見積もる', () => {
  assert.equal(textWidth('99.95万'), 62.5);
  assert.equal(textWidth(''), 0);
});

test('左余白は最も幅の広い目盛りに合わせ、描画幅を 180px 以上残す', () => {
  assert.equal(leftMargin(['0'], 320), 62);
  assert.equal(leftMargin(tickLabels([2500]), 320), 65.5);
  assert.equal(leftMargin(tickLabels([1004000, 0]), 320), 80.5);
  assert.equal(leftMargin(tickLabels([1004000, 0]), 260), 64);
  assert.equal(leftMargin(tickLabels([1000000, 1000100]), 320), 90);
});

test('左余白が上限に達したときだけ 99.95万 をちぢめる', () => {
  const labels = ['100万', '99.95万', '99.9万'];
  const wideMargin = leftMargin(labels, 1100);
  const narrowMargin = leftMargin(labels, 260);
  assert.equal(wideMargin, 80.5);
  assert.equal(fitLabel('99.95万', wideMargin - 10).textLength, null);
  assert.equal(narrowMargin, 64);
  assert.equal(fitLabel('99.95万', narrowMargin - 10).textLength, 54);
});

test('上の余白は基準線があれば 24、なければ 14', () => {
  assert.equal(topMargin(true), 24);
  assert.equal(topMargin(false), 14);
});

test('最初・まん中・最後の点で「開始」の文字がグラフの内側に収まる', (t) => {
  function element() {
    return {
      attrs: {},
      children: [],
      classList: { add() {} },
      setAttribute(name, value) { this.attrs[name] = String(value); },
      appendChild(child) { this.children.push(child); },
      addEventListener() {},
    };
  }
  globalThis.document = { createElement: element, createElementNS: element };
  t.after(() => { delete globalThis.document; });
  const points = [100, 110, 120].map((value, index) => ({ label: String(index), value }));
  for (const startIndex of [0, 1, 2]) {
    const chart = element();
    chart.clientWidth = 260;
    renderLine(chart, { points, startIndex });
    const [plot] = chart.children[0].children;
    const startLine = plot.children.find(({ attrs }) => attrs.class === 'chart-start');
    const label = plot.children.find((child) => child.textContent === '開始');
    const plotWidth = Number(plot.children.find(({ attrs }) => attrs.fill === 'transparent').attrs.width);
    const lineX = Number(startLine.attrs.x1);
    const labelX = Number(label.attrs.x);
    const width = textWidth(label.textContent);
    const anchor = startIndex === 2 ? 'end' : 'start';
    assert.equal(lineX, startIndex * plotWidth / 2);
    assert.equal(label.attrs['text-anchor'], anchor);
    assert.equal(labelX, lineX + (anchor === 'end' ? -4 : 4));
    const left = anchor === 'end' ? labelX - width : labelX;
    assert.ok(left >= 0 && left + width <= plotWidth);
  }
});

test('基準線が目盛りの中にあれば文字を線の上に書く', () => {
  const top = topMargin(true);
  for (let by = 0; by <= 200; by++) {
    assert.equal(baselineLabelY(by, top), by - 5);
  }
});

test('基準線の上に文字が収まらないときは線の下に書く', () => {
  assert.equal(baselineLabelY(0, 14), 16);
  assert.equal(baselineLabelY(2, 14), 18);
  assert.equal(baselineLabelY(3, 14), 19);
  assert.equal(baselineLabelY(5, 14), 21);
  assert.equal(baselineLabelY(6, 14), 1);
  assert.equal(baselineLabelY(100, 14), 95);
});

test('小さな変化でも、それぞれの目盛りを異なる文字列にする', () => {
  for (const values of [[1000000, 1000400], [950000, 1050000], [1450, 2900], [142.05, 151.2], [10000, 10070]]) {
    const labels = tickLabels(scale(values, 200).ticks);
    assert.equal(new Set(labels).size, labels.length, values.join(' → '));
  }
});

test('重複がなければ目盛りは短い形のままにする', () => {
  assert.deepEqual(tickLabels(scale([1000000, 1004000], 200).ticks),
    ['100万', '100.1万', '100.2万', '100.3万', '100.4万']);
});

test('目盛りが 1 つでも空でも文字列の配列を返す', () => {
  assert.deepEqual(tickLabels([1000000]), ['100万']);
  assert.deepEqual(tickLabels([]), []);
});

test('余白に収まらない目盛りの文字だけをちぢめる', () => {
  assert.deepEqual(fitLabel('100万', 52), { textLength: null });
  assert.deepEqual(fitLabel('1,000,000.5', 46), { textLength: 46 });
});

test('最小間隔が 1 円なら目盛りは整数で文字列も重複しない', () => {
  const { ticks } = scale([1000000, 1000001], 200, [], 1);
  assert.deepEqual(ticks, [1000000, 1000001]);
  const labels = tickLabels(ticks);
  assert.equal(new Set(labels).size, labels.length);
});

test('最小間隔を指定しなければ小数の目盛りも使う', () => {
  const { ticks } = scale([1000000, 1000001], 200);
  assert.deepEqual(ticks, [1000000, 1000000.5, 1000001]);
});

test('極端な値や有限の値がない場合も、安全な目盛りを返す', () => {
  for (const values of [
    [0, Number.MAX_VALUE],
    [-Number.MAX_VALUE, Number.MAX_VALUE],
    [1e308, 1e308],
    [NaN, Infinity]
  ]) {
    const { min, max, step, ticks } = scale(values, 200);
    assert.ok(Number.isFinite(min) && Number.isFinite(max) && Number.isFinite(step));
    assert.ok(max > min && step > 0);
    assert.ok(ticks.length >= 2 && ticks.length <= 12);
    assert.ok(ticks.every(Number.isFinite));
  }
  assert.deepEqual(scale([NaN, Infinity], 200).ticks, [0, 1]);
});

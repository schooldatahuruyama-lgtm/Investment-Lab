const test = require('node:test');
const assert = require('node:assert/strict');
const { scale, linePath, shortYen, leftMargin } = require('../js/chart.js');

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
});

test('左余白は最長の目盛りに合わせ、描画幅を 180px 以上残す', () => {
  assert.equal(leftMargin([2500], 320), 62);
  assert.equal(leftMargin([1004000, 0], 320), 68);
  assert.equal(leftMargin([1004000, 0], 260), 64);
});

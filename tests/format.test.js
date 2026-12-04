const test = require('node:test');
const assert = require('node:assert/strict');
const format = require('../js/format.js');

test('円と価格は桁区切りと商品の小数桁で表示する', () => {
  assert.equal(format.yen(1234567), '1,234,567円');
  assert.equal(format.yen(142.05, 2), '142.05円');
  assert.equal(format.yen(0, 2), '0.00円');
  assert.equal(format.yen(-25), '-25円');
  assert.equal(format.price({ digits: 2 }, 142.5), '142.50円');
  assert.equal(format.price({}, 1000), '1,000円');
});

test('増減額は正負とゼロの記号を付ける', () => {
  assert.equal(format.signYen(39208), '+39,208円');
  assert.equal(format.signYen(-11660), '−11,660円');
  assert.equal(format.signYen(0), '±0円');
});

test('変化率は小数 1 桁で、絶対値 0.05 から増減として表示する', () => {
  for (const pct of [0, 0.04, -0.04]) {
    assert.deepEqual(format.change(pct), { cls: 'flat', text: '― 0.0%' });
  }
  assert.deepEqual(format.change(0.05), { cls: 'up', text: '▲ +0.1%' });
  assert.deepEqual(format.change(-0.05), { cls: 'down', text: '▼ −0.1%' });
  assert.deepEqual(format.change(3.92), { cls: 'up', text: '▲ +3.9%' });
  assert.deepEqual(format.change(-28.64), { cls: 'down', text: '▼ −28.6%' });
});

test('月は開始、開始後、開始前を表示する', () => {
  assert.equal(format.monthLabel(0), '開始');
  assert.equal(format.monthLabel(14), '14か月目');
  assert.equal(format.monthLabel(-12), '12か月前');
});

test('業績は小数 1 桁の割合で表示する', () => {
  assert.equal(format.signPct(0.71), '+0.7%');
  assert.equal(format.signPct(-8.14), '−8.1%');
  assert.equal(format.signPct(0), '0.0%');
});

test('リスク、期間、はじめの資金を表示する', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(format.riskWord), ['とても小さい', '小さい', '中くらい', '大きい', 'とても大きい']);
  assert.deepEqual([12, 36, 60].map(format.periodLabel), ['1 年', '3 年', '5 年']);
  assert.deepEqual([100000, 1000000, 3000000].map(format.cashLabel), ['10万円', '100万円', '300万円']);
});

test('取引エラーは未知のコードも含めて文で表示する', () => {
  for (const code of ['cash', 'qty', 'holding', 'reason', 'note', 'finished', 'product', 'duplicate', 'unknown', 'toString']) {
    assert.equal(typeof format.errorText(code, 'buy'), 'string');
    assert.ok(format.errorText(code, 'sell').length > 0);
  }
  assert.equal(format.errorText('duplicate'), 'この取引はもう記録されています。');
});

// 乱数とデータの確認
const test = require('node:test');
const assert = require('node:assert');
const rng = require('../js/rng.js');
const data = require('../js/data.js');

test('同じ種なら同じ列、ちがう種ならちがう列', () => {
  const a = rng.create(123), b = rng.create(123), c = rng.create(124);
  const la = [], lb = [], lc = [];
  for (let i = 0; i < 20; i++) { la.push(a.next()); lb.push(b.next()); lc.push(c.next()); }
  assert.deepStrictEqual(la, lb);
  assert.notDeepStrictEqual(la, lc);
  la.forEach(v => assert.ok(v >= 0 && v < 1));
});

test('正規分布の平均と分散がおおよそ合う', () => {
  const r = rng.create(7);
  let sum = 0, sq = 0; const n = 20000;
  for (let i = 0; i < n; i++) { const v = r.normal(); sum += v; sq += v * v; }
  assert.ok(Math.abs(sum / n) < 0.03);
  assert.ok(Math.abs(sq / n - 1) < 0.05);
});

test('derive はラベルごとにちがう種を作る', () => {
  assert.notStrictEqual(rng.derive(1, 'a'), rng.derive(1, 'b'));
  assert.strictEqual(rng.derive(1, 'a'), rng.derive(1, 'a'));
});

test('商品: id が重複せず、同梱する種類すべてに商品がある', () => {
  const ids = data.PRODUCTS.map(p => p.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  data.TYPES.filter(t => t.id !== 'custom').forEach(t => assert.ok(data.PRODUCTS.some(p => p.type === t.id), t.id));
  data.PRODUCTS.forEach(p => {
    assert.ok(data.type(p.type));
    assert.ok(p.risk >= 1 && p.risk <= 5 && p.desc && p.unit);
    if (p.real) {
      assert.equal(p.type, 'fx');
      assert.equal(p.start, undefined);
      assert.equal(p.mu, undefined);
    } else assert.ok(p.start > 0);
    if (p.type === 'stock') assert.ok(data.SECTORS[p.sector] && p.business);
  });
  assert.strictEqual(data.PRODUCTS.filter(p => p.type === 'stock').length, 8);
});

test('ニュース: 15 種類以上、文面 2 つ以上、効果は実在する業種・種類だけ', () => {
  assert.ok(data.NEWS.length >= 15);
  const typeIds = data.TYPES.map(t => t.id);
  data.NEWS.forEach(n => {
    assert.ok(n.title.length >= 2 && n.body.length >= 2, n.id);
    Object.keys(n.effects.sectors || {}).forEach(s => assert.ok(data.SECTORS[s], n.id + ' ' + s));
    Object.keys(n.effects.types || {}).forEach(t => assert.ok(typeIds.includes(t), n.id + ' ' + t));
    if (n.effects.self) assert.strictEqual(n.target, 'stock');
    n.title.concat(n.body).forEach(text => {
      ['株価', '値上がり', '値下がり', 'おすすめ', '買い時', '必ず'].forEach(w => assert.ok(!text.includes(w), n.id + ': ' + w));
    });
  });
});

test('理由は 7 つ、チュートリアルは 6 段階', () => {
  assert.strictEqual(data.REASONS.length, 7);
  assert.strictEqual(data.TUTORIAL.length, 6);
  data.TUTORIAL.forEach(l => assert.ok(l.title && l.body.length && l.point));
});

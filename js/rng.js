// 種（seed）から作る乱数。同じ種なら、いつも同じ数の列になる。
(function (root) {
  'use strict';

  // 文字列を 32 ビットの整数にする（FNV-1a）
  function hash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // 種とラベルから、別の独立した種を作る
  function derive(seed, label) {
    return hash(String(seed >>> 0) + ':' + label);
  }

  function create(seed) {
    var a = seed >>> 0;
    var spare = null;
    function next() { // mulberry32
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function normal() { // 標準正規分布（ボックス＝ミュラー法）
      if (spare !== null) { var s = spare; spare = null; return s; }
      var u = 0;
      while (u < 1e-12) u = next();
      var v = next();
      var r = Math.sqrt(-2 * Math.log(u));
      spare = r * Math.sin(2 * Math.PI * v);
      return r * Math.cos(2 * Math.PI * v);
    }
    function range(min, max) { return min + (max - min) * next(); }
    function int(min, max) { return min + Math.floor(next() * (max - min + 1)); }
    function pick(list) { return list[Math.floor(next() * list.length)]; }
    return { next: next, normal: normal, range: range, int: int, pick: pick };
  }

  // 新しいゲームの種（ここだけ Math.random を使う）
  function randomSeed() {
    return (Math.floor(Math.random() * 4294967296) ^ (Date.now() & 0xffffffff)) >>> 0;
  }

  var api = { create: create, derive: derive, hash: hash, randomSeed: randomSeed };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { rng: api });
})(typeof self !== 'undefined' ? self : this);

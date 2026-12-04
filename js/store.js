// 保存と読み込み。こわれたデータは読みこまず、勝手に直さない。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var data = node ? require('./data.js') : root.InvestLab.data;

  function isInt(v) { return Number.isSafeInteger(v); }
  function isMoney(v) { return isInt(v) && v >= 0 && v <= config.MAX_MONEY; }
  function isQty(v) { return isInt(v) && v > 0 && v <= config.MAX_QTY; }
  var reasonIds = data.REASONS.map(function (r) { return r.id; });

  // 直す所の一覧を返す。空なら合格。
  function validate(s) {
    var errors = [];
    if (!s || typeof s !== 'object' || Array.isArray(s)) return ['形がちがう'];
    if (s.v !== 1) errors.push('版がちがう');
    if (!isInt(s.seed) || s.seed < 0) errors.push('seed');
    if (config.PERIODS.indexOf(s.months) === -1) errors.push('months');
    if (!isInt(s.month) || s.month < 0 || s.month > s.months) errors.push('month');
    if (config.CASHES.indexOf(s.startCash) === -1) errors.push('startCash');
    if (!isMoney(s.cash)) errors.push('cash');
    if (s.finished !== (s.month >= s.months)) errors.push('finished');
    if (!s.holdings || typeof s.holdings !== 'object' || Array.isArray(s.holdings)) errors.push('holdings');
    else Object.keys(s.holdings).forEach(function (id) {
      var h = s.holdings[id];
      if (!data.product(id)) errors.push('知らない商品: ' + id);
      else if (!h || !isQty(h.qty) || !isMoney(h.cost)) errors.push('保有: ' + id);
    });
    if (!Array.isArray(s.trades)) errors.push('trades');
    else {
      var seen = {};
      var lastMonth = 0;
      s.trades.forEach(function (t, i) {
        var ok = t && isInt(t.no) && !seen[t.no] && isInt(t.month) && t.month >= lastMonth && t.month <= s.month &&
          (t.side === 'buy' || t.side === 'sell') && data.product(t.productId) &&
          isQty(t.qty) && isMoney(t.price) && t.price > 0 &&
          Array.isArray(t.reasons) && typeof t.note === 'string' && typeof t.reflection === 'string' &&
          t.reasons.length > 0 && new Set(t.reasons).size === t.reasons.length &&
          t.reasons.every(function (id) { return reasonIds.indexOf(id) !== -1; }) &&
          (t.reasons.indexOf('other') === -1 || t.note.trim() !== '') &&
          t.note.length <= config.NOTE_MAX && t.reflection.length <= config.NOTE_MAX;
        if (!ok) errors.push('取引 ' + i);
        else {
          seen[t.no] = true;
          lastMonth = t.month;
        }
      });
    }
    if (!Array.isArray(s.assetHistory) || s.assetHistory.length !== (isInt(s.month) ? s.month + 1 : -1) ||
        !s.assetHistory.every(isMoney)) errors.push('assetHistory');
    return errors;
  }

  // storage: localStorage と同じ形のもの（テストでは差しかえる）
  function create(storage) {
    function available() {
      try {
        var k = config.STORE_KEY + '.test';
        storage.setItem(k, '1');
        storage.removeItem(k);
        return true;
      } catch (e) { return false; }
    }
    function load() {
      var text;
      try { text = storage.getItem(config.STORE_KEY); } catch (e) { return { empty: true, unavailable: true }; }
      if (text === null || text === undefined) return { empty: true };
      var obj;
      try { obj = JSON.parse(text); } catch (e) { return { broken: true }; }
      if (validate(obj).length) return { broken: true };
      return { state: obj };
    }
    function save(state) {
      try { storage.setItem(config.STORE_KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
    }
    function clear() {
      try { storage.removeItem(config.STORE_KEY); return true; } catch (e) { return false; }
    }
    return { available: available, load: load, save: save, clear: clear };
  }

  var api = { validate: validate, create: create };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { store: api });
})(typeof self !== 'undefined' ? self : this);

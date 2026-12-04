// 保存と読み込み。こわれたデータは読みこまず、勝手に直さない。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var data = node ? require('./data.js') : root.InvestLab.data;

  function isInt(v) { return Number.isSafeInteger(v); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // 直す所の一覧を返す。空なら合格。
  function validate(s) {
    var errors = [];
    if (!s || typeof s !== 'object' || Array.isArray(s)) return ['形がちがう'];
    if (s.v !== 1) errors.push('版がちがう');
    if (!isInt(s.seed) || s.seed < 0) errors.push('seed');
    if (config.PERIODS.indexOf(s.months) === -1) errors.push('months');
    if (!isInt(s.month) || s.month < 0 || s.month > s.months) errors.push('month');
    if (!isNum(s.startCash) || s.startCash <= 0) errors.push('startCash');
    if (!isNum(s.cash) || s.cash < 0) errors.push('cash');
    if (typeof s.finished !== 'boolean') errors.push('finished');
    if (!s.holdings || typeof s.holdings !== 'object' || Array.isArray(s.holdings)) errors.push('holdings');
    else Object.keys(s.holdings).forEach(function (id) {
      var h = s.holdings[id];
      if (!data.product(id)) errors.push('知らない商品: ' + id);
      else if (!h || !isInt(h.qty) || h.qty <= 0 || !isNum(h.avgCost) || h.avgCost < 0) errors.push('保有: ' + id);
    });
    if (!Array.isArray(s.trades)) errors.push('trades');
    else {
      var seen = {};
      s.trades.forEach(function (t, i) {
        var ok = t && isInt(t.no) && !seen[t.no] && isInt(t.month) && t.month >= 0 && t.month <= s.months &&
          (t.side === 'buy' || t.side === 'sell') && data.product(t.productId) &&
          isInt(t.qty) && t.qty > 0 && isNum(t.price) && t.price > 0 &&
          Array.isArray(t.reasons) && typeof t.note === 'string' && typeof t.reflection === 'string' &&
          t.note.length <= config.NOTE_MAX && t.reflection.length <= config.NOTE_MAX;
        if (!ok) errors.push('取引 ' + i);
        else seen[t.no] = true;
      });
    }
    if (!Array.isArray(s.assetHistory) || s.assetHistory.length !== (isInt(s.month) ? s.month + 1 : -1) ||
        !s.assetHistory.every(function (v) { return isNum(v) && v >= 0; })) errors.push('assetHistory');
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

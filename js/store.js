// 保存と読み込み。こわれたデータは読みこまず、勝手に直さない。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var data = node ? require('./data.js') : root.InvestLab.data;

  var dataset = node ? require('./dataset.js') : root.InvestLab.dataset;
  var market = node ? require('./market.js') : root.InvestLab.market;
  var life = node ? require('./life.js') : root.InvestLab.life;

  function validLedger(ledger, month, product) {
    return Array.isArray(ledger) && ledger.length === month && Array.from(ledger).every(function (row, index) {
      return row && row.month === index + 1 &&
        ['gross', 'tax', 'insurance', 'bonus', 'living', 'interest', 'repaid', 'borrowed'].every(function (key) {
          return isMoney(row[key]);
        }) &&
        (row.cash === undefined || isMoney(row.cash)) && (row.debt === undefined || isMoney(row.debt)) &&
        (row.event === null || (row.event && config.LIFE.EVENTS.some(function (event) {
          return event.id === row.event.id;
        }) && isInt(row.event.amount) && Math.abs(row.event.amount) <= config.MAX_MONEY)) &&
        Array.isArray(row.plan) && Array.from(row.plan).every(function (item) {
          var offered = item && product(item.productId);
          return offered && isQty(item.qty, offered) && item.qty <= config.LIFE.PLAN_QTY_MAX &&
            isMoney(item.price) && item.price > 0 && typeof item.bought === 'boolean' &&
            (item.reason === undefined || (!item.bought && ['cash', 'debt', 'limit', 'trades'].includes(item.reason)));
        });
    });
  }

  function isInt(v) { return Number.isSafeInteger(v); }
  function isMoney(v) { return isInt(v) && v >= 0 && v <= config.MAX_MONEY; }
  function isQty(v, product) { return isInt(v) && v > 0 && v <= (product.custom ? config.CUSTOM_QTY_MAX : config.MAX_QTY); }
  var reasonIds = data.REASONS.map(function (r) { return r.id; });

  // 直す所の一覧を返す。空なら合格。
  function validate(s, options) {
    var errors = [];
    if (!s || typeof s !== 'object' || Array.isArray(s)) return ['形がちがう'];
    if (!dataset.validateSpec(s.market, s.months).ok) return ['market'];
    var household = life.isLife(s);
    function product(id) { return market.product(id, s.market); }
    if (s.mode !== undefined && !config.MODES.includes(s.mode)) errors.push('mode');
    if (household) {
      if (!s.life || typeof s.life !== 'object' || Array.isArray(s.life) ||
          !life.style(s.life.style) || !life.setPlan(s, s.life.plan).ok || !isMoney(s.life.debt) ||
          !isMoney(s.life.taxPaid) || (s.life.saleTax !== undefined && !isMoney(s.life.saleTax)) ||
          !validLedger(s.life.ledger, s.month, product)) errors.push('life');
    } else if (s.life !== undefined) errors.push('life');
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
      var offered = product(id);
      if (!offered) errors.push('知らない商品: ' + id);
      else if (!h || !isQty(h.qty, offered) || !isMoney(h.cost)) errors.push('保有: ' + id);
    });
    if (!Array.isArray(s.trades)) errors.push('trades');
    else {
      // 保存済みの記録は、取引の上限を入れる前のものも読みこむ。
      if (s.trades.length > config.TRADES_MAX && !(options && options.allowLegacyTrades)) errors.push('trades');
      var seen = {};
      var lastMonth = 0;
      s.trades.forEach(function (t, i) {
        var offered = t && product(t.productId);
        var ok = offered && isInt(t.no) && !seen[t.no] && isInt(t.month) && t.month >= lastMonth && t.month <= s.month &&
          (t.side === 'buy' || t.side === 'sell') &&
          isQty(t.qty, offered) && isMoney(t.price) && t.price > 0 &&
          Array.isArray(t.reasons) && typeof t.note === 'string' && typeof t.reflection === 'string' &&
          t.reasons.length > 0 && new Set(t.reasons).size === t.reasons.length &&
          (t.auto === true
            ? household && t.side === 'buy' && t.reasons.length === 1 && t.reasons[0] === data.AUTO_REASON.id && t.note === ''
            : (t.auto === undefined || t.auto === false) &&
              t.reasons.every(function (id) { return reasonIds.indexOf(id) !== -1; })) &&
          (t.tax === undefined || isMoney(t.tax)) &&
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
        !s.assetHistory.every(function (amount) {
          return typeof amount === 'number' && isMoney(household ? Math.abs(amount) : amount);
        })) errors.push('assetHistory');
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
      if (validate(obj, { allowLegacyTrades: true }).length) return { broken: true };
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

// ルームの入力、保存データと進み具合を扱う。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var data = node ? require('./data.js') : root.InvestLab.data;
  var dataset = node ? require('./dataset.js') : root.InvestLab.dataset;
  var market = node ? require('./market.js') : root.InvestLab.market;
  var portfolio = node ? require('./portfolio.js') : root.InvestLab.portfolio;
  var store = node ? require('./store.js') : root.InvestLab.store;
  var STATE_MAX = 3000000;
  var CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  function secureRandom() {
    var crypto = globalThis.crypto;
    if (!crypto || !crypto.getRandomValues) throw new Error('安全な乱数を使えません');
    return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
  }

  function randomText(chars, length, random) {
    var result = '';
    for (var i = 0; i < length; i++) result += chars[Math.floor(random() * chars.length)];
    return result;
  }

  function halfWidth(text) {
    return text.replace(/[！-～]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); });
  }

  function normalizeCode(text) {
    if (typeof text !== 'string') return null;
    var code = halfWidth(text).replace(/[\s-]/g, '').replace(/[a-z]/g, function (c) { return c.toUpperCase(); });
    return code.length === 6 && code.split('').every(function (c) { return CODE_CHARS.includes(c); }) ? code : null;
  }

  function parseSeatNo(text) {
    if (typeof text !== 'string') return null;
    var digits = halfWidth(text).trim();
    var no = Number(digits);
    return /^[0-9]+$/.test(digits) && no >= 1 && no <= 99 ? no : null;
  }

  var AUTO_MINUTES = [1, 2, 3];
  var AUTO_DEFAULT = 2;

  function autoStep(options) {
    if (!options.running || options.month >= options.months || !Number.isFinite(options.now) ||
        !Number.isFinite(options.deadline) || !AUTO_MINUTES.includes(options.minutes)) {
      return { advance: false, deadline: null, running: false };
    }
    if (options.now >= options.deadline) {
      return {
        advance: true, deadline: options.now + options.minutes * 60000,
        running: options.month + 1 < options.months
      };
    }
    return { advance: false, deadline: options.deadline, running: true };
  }

  function remaining(deadline, now) {
    var seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
    var minutes = Math.floor(seconds / 60);
    return 'あと ' + (minutes ? minutes + ' 分 ' : '') + seconds % 60 + ' 秒';
  }

  function newMeta(options) {
    var meta = {
      owner: options.owner, name: options.name.trim(), code: options.code, seed: options.seed,
      months: options.months, cash: options.cash, pace: options.pace,
      month: 0,
      createdAt: options.now, expiresAt: options.keepUntil, closed: false
    };
    if (Number.isInteger(options.month) && options.month >= 0 && options.month <= options.months) {
      meta.month = options.month;
    }
    if (options.mode === 'saving' || options.mode === 'life') meta.mode = options.mode;
    if (options.market && options.market.kind !== 'fiction' && dataset.validateSpec(options.market, meta.months).ok) {
      meta.market = JSON.parse(JSON.stringify(options.market));
      if (meta.market.custom && !meta.market.custom.length) delete meta.market.custom;
    }
    if (options.products !== undefined) meta.products = options.products;
    return meta;
  }

  function validateMeta(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return ['形がちがう'];
    var errors = [];
    if (typeof meta.owner !== 'string' || !meta.owner) errors.push('owner');
    if (typeof meta.name !== 'string' || !meta.name || meta.name !== meta.name.trim() || meta.name.length > 30) errors.push('name');
    if (typeof meta.code !== 'string' || normalizeCode(meta.code) !== meta.code) errors.push('code');
    if (!Number.isInteger(meta.seed) || meta.seed < 0 || meta.seed > 4294967295) errors.push('seed');
    if (!config.PERIODS.includes(meta.months)) errors.push('months');
    if (!config.CASHES.includes(meta.cash)) errors.push('cash');
    if (!['teacher', 'student', 'auto'].includes(meta.pace)) errors.push('pace');
    if (!Number.isInteger(meta.month) || meta.month < 0 || meta.month > meta.months) errors.push('month');
    if (!Number.isInteger(meta.createdAt) || meta.createdAt < 0) errors.push('createdAt');
    if (!Number.isInteger(meta.expiresAt) || meta.expiresAt < 0) errors.push('expiresAt');
    if (meta.mode !== undefined && !config.MODES.includes(meta.mode)) errors.push('mode');
    if (meta.market !== undefined && (!dataset.validateSpec(meta.market, meta.months).ok ||
        !['real', 'replay'].includes(meta.market.kind))) errors.push('market');
    if (meta.closed !== undefined && typeof meta.closed !== 'boolean') errors.push('closed');
    if (meta.products !== undefined && (!meta.products || typeof meta.products !== 'object' ||
        Array.isArray(meta.products) || Object.keys(meta.products).some(function (id) {
          return !market.product(id, meta.market) || meta.products[id] !== true;
        }))) errors.push('products');
    if (meta.forced !== undefined && !validForced(meta.forced, meta.months)) errors.push('forced');
    return errors;
  }

  function validForced(forced, months) {
    if (!forced || typeof forced !== 'object') return false;
    var normalized = market.normalizeForced(forced, months);
    return Object.keys(forced).every(function (month) {
      var value = forced[month];
      if (Array.isArray(forced) && value == null) return true;
      if (!Object.prototype.hasOwnProperty.call(normalized, month)) return false;
      var keys = Object.keys(value);
      return keys.length === normalized[month].length &&
        (!Array.isArray(value) || value.length === keys.length) &&
        keys.every(function (key, i) { return key === String(i); });
    });
  }

  function marketOptions(meta) {
    return { forced: market.normalizeForced(meta.forced, meta.months), real: dataset.resolve(meta.market, meta.months) };
  }

  function sameMarket(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    var keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(function (key) {
      return Object.hasOwn(b, key) && sameMarket(a[key], b[key]);
    });
  }

  function newerMeta(current, stored) {
    if (!stored || ['code', 'seed', 'months', 'cash', 'mode'].some(function (field) {
      return current[field] !== stored[field];
    }) || !sameMarket(current.market, stored.market) || stored.month < current.month) return current;
    if (stored.month > current.month) return stored;
    var before = marketOptions(current).forced;
    var after = marketOptions(stored).forced;
    var containsAll = Object.keys(before).every(function (month) {
      return before[month].every(function (id) { return (after[month] || []).includes(id); });
    });
    return containsAll && Object.keys(after).some(function (month) {
      return after[month].length > (before[month] || []).length;
    }) ? stored : current;
  }

  function addForced(meta, newsId, currentMarket) {
    if (meta.month >= meta.months) return { ok: false, reason: 'finished' };
    if (!data.NEWS.some(function (tpl) { return tpl.id === newsId; })) return { ok: false, reason: 'unknown' };
    var forced = marketOptions(meta).forced;
    var ids = forced[meta.month] || [];
    if (ids.indexOf(newsId) !== -1 || market.newsAt(currentMarket, meta.month).some(function (item) {
      return !item.real && item.id === newsId;
    })) return { ok: false, reason: 'duplicate' };
    if (ids.length >= market.MAX_FORCED) return { ok: false, reason: 'full' };
    forced[meta.month] = ids.concat(newsId);
    return { ok: true, forced: forced };
  }

  function catchUp(state, meta) {
    if (state.finished || (meta.pace !== 'teacher' && meta.pace !== 'auto')) return 0;
    return Math.max(0, Math.min(meta.month, meta.months) - state.month);
  }

  function canAdvance(state, meta) {
    return meta.pace === 'student' && state.month < meta.month && !state.finished;
  }

  function productIds(meta) {
    var products = meta.products;
    var all = !products || !Object.keys(products).length;
    return market.products(meta.market).filter(function (product) {
      return all || products[product.id] === true;
    }).map(function (product) { return product.id; });
  }

  function advance(state, market, meta) {
    return portfolio.advance(state, market, { allowed: productIds(meta) });
  }

  var paths = {
    code: function (code) { return 'codes/' + code; },
    room: function (room) { return 'rooms/' + room; },
    meta: function (room) { return 'rooms/' + room + '/meta'; },
    seats: function (room) { return 'rooms/' + room + '/seats'; },
    seat: function (room, no) { return 'rooms/' + room + '/seats/' + no; },
    student: function (room, no) { return 'rooms/' + room + '/students/' + no; },
    summaries: function (room) { return 'rooms/' + room + '/summary'; },
    summary: function (room, no) { return 'rooms/' + room + '/summary/' + no; },
    evals: function (room) { return 'rooms/' + room + '/evals'; },
    eval: function (room, no) { return 'rooms/' + room + '/evals/' + no; },
    teacherRooms: function (uid) { return 'teacherRooms/' + uid; },
    teacherRoom: function (uid, room) { return 'teacherRooms/' + uid + '/' + room; }
  };

  function unpackState(record, meta) {
    if (!record || typeof record.state !== 'string') return { broken: true };
    try {
      var state = JSON.parse(record.state);
      if (!store.validate(state, { allowLegacyTrades: true }).length && state.seed === meta.seed && state.months === meta.months &&
          (state.mode || 'invest') === (meta.mode || 'invest') && state.startCash === meta.cash &&
          sameMarket(state.market, meta.market) && state.month <= meta.months) return { state: state };
    } catch (error) {
      return { broken: true };
    }
    return { broken: true };
  }

  function summarize(state, now) {
    return {
      month: state.month, trades: state.trades.length, updatedAt: now,
      reflections: state.trades.filter(function (trade) { return trade.reflection.trim(); }).length
    };
  }

  function newer(local, remote, tie) {
    if (!remote) return 'local';
    if (!local) return 'remote';
    var difference = local.month - remote.month || local.trades - remote.trades || local.reflections - remote.reflections;
    if (difference === 0) return tie || 'local';
    return difference < 0 ? 'remote' : 'local';
  }

  function choose(local, remote) {
    if (!remote) return 'local';
    if (!local || !local.pending) return 'remote';
    if (remote.updatedAt === local.syncedAt) return 'local';
    return newer(summarize(local.state), summarize(remote.state), 'remote');
  }

  var api = {
    AUTO_MINUTES: AUTO_MINUTES, AUTO_DEFAULT: AUTO_DEFAULT, autoStep: autoStep, remaining: remaining,
    STATE_MAX: STATE_MAX, MAX_FORCED: market.MAX_FORCED,
    CODE_CHARS: CODE_CHARS, secureRandom: secureRandom, normalizeCode: normalizeCode, parseSeatNo: parseSeatNo,
    makeCode: function (random) { return randomText(CODE_CHARS, 6, random); },
    makeRoomId: function (random) { return randomText('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 20, random); },
    sameMarket: sameMarket, marketOptions: marketOptions, newerMeta: newerMeta, addForced: addForced, catchUp: catchUp, canAdvance: canAdvance,
    allowed: function (meta, productId) { return productIds(meta).indexOf(productId) !== -1; },
    newMeta: newMeta, validateMeta: validateMeta, productIds: productIds, advance: advance, paths: paths, unpackState: unpackState,
    newState: function (meta, options) {
      return portfolio.newGame({ seed: meta.seed, months: meta.months, cash: meta.cash,
        mode: meta.mode, market: meta.market, style: options && options.style });
    },
    packState: function (state, now) { return { state: JSON.stringify(state), updatedAt: now }; },
    summarize: summarize, newer: newer, choose: choose,
    storeKey: function (room, no) { return 'investlab.room.' + room + '.' + no + '.v1'; }
  };
  if (node) module.exports = api;
  else root.InvestLab.room = api;
})(typeof self !== 'undefined' ? self : this);

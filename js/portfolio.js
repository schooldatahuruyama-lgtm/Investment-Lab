// 売買・評価・月の進行。どの関数も元の状態を変えず、新しい状態を返す。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var data = node ? require('./data.js') : root.InvestLab.data;
  var marketLib = node ? require('./market.js') : root.InvestLab.market;

  var dataset = node ? require('./dataset.js') : root.InvestLab.dataset;
  var life = node ? require('./life.js') : root.InvestLab.life;

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function newGame(opts) {
    var state = {
      v: 1,
      seed: opts.seed >>> 0,
      months: opts.months,
      month: 0,
      startCash: opts.cash,
      cash: opts.cash,
      holdings: {},
      trades: [],
      assetHistory: [opts.cash],
      tutorialDone: false,
      finished: false
    };
    if (opts.market && opts.market.kind !== 'fiction' && dataset.validateSpec(opts.market, opts.months).ok) {
      state.market = clone(opts.market);
    }
    if (life.isLife(opts)) {
      state.mode = opts.mode;
      state.life = { style: opts.style || config.LIFE.DEFAULT_STYLE, plan: [], debt: 0, taxPaid: 0, ledger: [] };
    }
    return state;
  }

  // 数量の文字を数にする。全角数字とカンマを受ける。だめなら null。
  function parseQty(text) {
    if (typeof text === 'number') text = String(text);
    if (typeof text !== 'string') return null;
    var s = text.trim().replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/[,，]/g, '');
    if (!/^\d+$/.test(s)) return null;
    var n = Number(s);
    if (!Number.isSafeInteger(n) || n <= 0 || n > config.MAX_QTY) return null;
    return n;
  }

  function nextNo(state) {
    var max = 0;
    state.trades.forEach(function (t) { if (t.no > max) max = t.no; });
    return max + 1;
  }

  // 売買に共通の確認。問題があればエラーのコードを返す。
  function check(state, order, selling) {
    if (state.finished || state.month >= state.months) return 'finished';
    if (state.trades.length >= config.TRADES_MAX) return 'trades';
    if (!marketLib.product(order.productId, state.market) &&
        !(selling && Object.hasOwn(state.holdings, order.productId))) return 'product';
    if (!Number.isSafeInteger(order.qty) || order.qty <= 0 || order.qty > config.MAX_QTY) return 'qty';
    var reasons = order.reasons;
    if (!Array.isArray(reasons) || reasons.length === 0) return 'reason';
    var known = data.REASONS.map(function (r) { return r.id; });
    for (var i = 0; i < reasons.length; i++) if (known.indexOf(reasons[i]) === -1) return 'reason';
    var note = order.note === undefined || order.note === null ? '' : order.note;
    if (typeof note !== 'string' || note.length > config.NOTE_MAX) return 'note';
    if (reasons.indexOf('other') !== -1 && note.trim() === '') return 'note';
    if (order.no !== undefined && state.trades.some(function (t) { return t.no === order.no; })) return 'duplicate';
    return null;
  }

  function record(state, side, order, price) {
    state.trades.push({
      no: order.no !== undefined ? order.no : nextNo(state),
      month: state.month,
      side: side,
      productId: order.productId,
      qty: order.qty,
      price: price,
      reasons: Array.from(new Set(order.reasons)),
      note: (order.note || '').trim(),
      reflection: ''
    });
  }

  // order: { productId, qty, reasons: [id], note, no }
  function buy(state, market, order) {
    var error = check(state, order);
    if (error) return { ok: false, error: error };
    var price = marketLib.priceAt(market, order.productId, state.month);
    if (!(price > 0)) return { ok: false, error: 'product' };
    var cost = price * order.qty;
    if (cost > state.cash) return { ok: false, error: 'cash' };
    var holding = state.holdings[order.productId];
    var product = marketLib.product(order.productId, state.market);
    var limit = product.custom ? config.CUSTOM_QTY_MAX : config.MAX_QTY;
    if ((holding ? holding.qty : 0) + order.qty > limit) return { ok: false, error: 'qty' };
    if (life.isLife(state) && ((holding ? holding.cost : 0) + cost > config.MAX_MONEY ||
        valuation(state, market).total > config.MAX_MONEY)) return { ok: false, error: 'money' };
    var next = clone(state);
    var h = next.holdings[order.productId] || { qty: 0, cost: 0 };
    h.cost += cost;
    h.qty += order.qty;
    next.holdings[order.productId] = h;
    next.cash -= cost;
    record(next, 'buy', order, price);
    return { ok: true, state: next };
  }

  function sell(state, market, order) {
    var error = check(state, order, true);
    if (error) return { ok: false, error: error };
    var h = state.holdings[order.productId];
    if (!h || h.qty < order.qty) return { ok: false, error: 'holding' };
    var price = marketLib.priceAt(market, order.productId, state.month);
    if (!(price > 0)) return { ok: false, error: 'product' };
    var household = life.isLife(state);
    // 税引き後の現金が保存できる範囲か確認する。
    var tax = household ? life.saleTax(state, market, order) : 0;
    var cash = state.cash + price * order.qty - tax;
    if (cash > config.MAX_MONEY) return { ok: false, error: 'money' };
    var next = clone(state);
    var nh = next.holdings[order.productId];
    nh.qty -= order.qty;
    if (nh.qty === 0) delete next.holdings[order.productId];
    else {
      // 取得代金の按分を整数演算で四捨五入する。
      var heldQty = BigInt(h.qty);
      nh.cost -= Number((BigInt(h.cost) * BigInt(order.qty) + heldQty / 2n) / heldQty);
    }
    next.cash = cash;
    record(next, 'sell', order, price);
    if (household) {
      next.life.saleTax = (next.life.saleTax || 0) + tax;
      if (next.life.saleTax > config.MAX_MONEY || valuation(next, market).total > config.MAX_MONEY) {
        return { ok: false, error: 'money' };
      }
      next.trades[next.trades.length - 1].tax = tax;
    }
    return { ok: true, state: next };
  }

  // 今の月で買える最大の数量
  function maxBuy(state, market, productId) {
    var price = marketLib.priceAt(market, productId, state.month);
    var product = marketLib.product(productId, state.market);
    if (!price || !product) return 0;
    var limit = product.custom ? config.CUSTOM_QTY_MAX : config.MAX_QTY;
    var h = state.holdings[productId];
    return Math.min(Math.floor(state.cash / price), limit - (h ? h.qty : 0));
  }

  function valuation(state, market, month) {
    var m = month === undefined ? state.month : month;
    var items = [];
    var total = state.cash;
    Object.keys(state.holdings).forEach(function (id) {
      var h = state.holdings[id];
      var price = marketLib.priceAt(market, id, m);
      var value = price * h.qty;
      var pnl = value - h.cost;
      total += value;
      items.push({
        productId: id, qty: h.qty, avgCost: h.cost / h.qty, price: price, value: value,
        pnl: pnl,
        pnlPct: h.cost > 0 ? pnl / h.cost * 100 : 0
      });
    });
    var order = marketLib.products(state.market).map(function (p) { return p.id; });
    items.sort(function (a, b) { return order.indexOf(a.productId) - order.indexOf(b.productId); });
    var byType = [];
    data.TYPES.forEach(function (t) {
      var value = 0;
      items.forEach(function (it) { if (marketLib.product(it.productId, state.market)?.type === t.id) value += it.value; });
      if (value > 0) byType.push({ type: t.id, name: t.name, color: t.color, value: value, share: total > 0 ? value / total : 0 });
    });
    var maxItem = null;
    items.forEach(function (it) { if (!maxItem || it.value > maxItem.value) maxItem = it; });
    var value = {
      total: total,
      cash: state.cash,
      cashShare: total > 0 ? state.cash / total : 0,
      items: items,
      byType: byType,
      pnl: total - state.startCash,
      returnPct: (total / state.startCash - 1) * 100,
      maxShare: maxItem && total > 0 ? maxItem.value / total : 0,
      maxProductId: maxItem ? maxItem.productId : null
    };
    if (life.isLife(state)) {
      value.debt = state.life.debt;
      value.netWorth = total - value.debt;
    }
    return value;
  }

  // 月を 1 つ進める。最後の月に着いたら終了にする。
  function advance(state, market, options) {
    if (state.finished || state.month >= state.months) {
      if (state.finished) return state;
      var done = clone(state);
      done.finished = true;
      return done;
    }
    if (life.isLife(state)) return life.step(state, market, null, options && options.allowed);
    var next = clone(state);
    next.month += 1;
    next.assetHistory[next.month] = valuation(next, market).total;
    if (next.month >= next.months) next.finished = true;
    return next;
  }

  // 取引のあと、価格がどう動いたか
  function tradeOutcome(state, market, trade) {
    var now = marketLib.priceAt(market, trade.productId, state.month);
    return {
      thenPrice: trade.price,
      nowPrice: now,
      changePct: trade.price > 0 ? (now / trade.price - 1) * 100 : 0,
      monthsPassed: state.month - trade.month
    };
  }

  function setReflection(state, no, text) {
    if (typeof text !== 'string' || text.length > config.NOTE_MAX) return state;
    var next = clone(state);
    next.trades.forEach(function (t) { if (t.no === no) t.reflection = text; });
    return next;
  }

  // 理由ごとの回数（まとめ用）
  function reasonCounts(state) {
    return data.REASONS.map(function (r) {
      var n = 0;
      state.trades.forEach(function (t) { if (t.reasons.indexOf(r.id) !== -1) n++; });
      return { id: r.id, label: r.label, count: n };
    });
  }

  var api = {
    newGame: newGame, parseQty: parseQty, nextNo: nextNo, buy: buy, sell: sell, maxBuy: maxBuy,
    valuation: valuation, advance: advance, tradeOutcome: tradeOutcome,
    setReflection: setReflection, reasonCounts: reasonCounts
  };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { portfolio: api });
})(typeof self !== 'undefined' ? self : this);

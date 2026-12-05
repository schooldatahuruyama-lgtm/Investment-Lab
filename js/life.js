// 資産形成・人生設計の家計と積立。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var data = node ? require('./data.js') : root.InvestLab.data;
  var rngLib = node ? require('./rng.js') : root.InvestLab.rng;
  var marketLib = node ? require('./market.js') : root.InvestLab.market;
  var C = config.LIFE;

  function isLife(state) { return state.mode === 'saving' || state.mode === 'life'; }

  function style(id) {
    return C.STYLES.find(function (item) { return item.id === id; }) || null;
  }

  function schedule(seed, months, mode) {
    var result = Array(months + 1).fill(null);
    if (mode !== 'life') return result;
    var rng = rngLib.create(rngLib.derive(seed, 'life'));
    var used = new Set();
    for (var month = 1; month <= months; month++) {
      var event = C.EVENTS.find(function (item) {
        return !used.has(item.id) && rng.next() < item.p;
      });
      if (!event) continue;
      var range = event.cost || event.gain;
      var amount = range ? rng.int(range[0] / 1000, range[1] / 1000) * 1000 : 0;
      // 出費は負、収入は正。収入の割合だけ変わるできごとは 0 円。
      result[month] = { id: event.id, amount: event.cost ? -amount : amount };
      if (event.once) used.add(event.id);
      if (event.months) month += event.months - 1;
    }
    return result;
  }

  function round100(value) { return Math.round(value / 100) * 100; }
  function deductions(amount) {
    return { tax: round100(amount * C.TAX_RATE), insurance: round100(amount * C.INSURANCE_RATE) };
  }

  function income(state, month, events) {
    events = events || schedule(state.seed, state.months, state.mode);
    var normal = round100(C.SALARY * Math.pow(1 + C.RAISE_PCT / 100, Math.floor((month - 1) / C.RAISE_EVERY)));
    var disruption = C.EVENTS.find(function (item) {
      return item.incomeFactor && events.slice(Math.max(1, month - item.months + 1), month + 1)
        .some(function (event) { return event && event.id === item.id; });
    });
    var gross = disruption ? Math.round(normal * disruption.incomeFactor) : normal;
    var bonus = !disruption && month % C.BONUS_EVERY === 0 ? normal : 0;
    var regular = deductions(gross);
    var extra = deductions(bonus);
    return {
      gross: gross, tax: regular.tax, insurance: regular.insurance, bonus: bonus,
      bonusTax: extra.tax, bonusInsurance: extra.insurance,
      net: gross + bonus - regular.tax - regular.insurance - extra.tax - extra.insurance
    };
  }

  function step(state, market, events, allowed) {
    if (!style(state.life.style) || state.finished || state.month >= state.months) return state;
    events = events || schedule(state.seed, state.months, state.mode);
    var next = JSON.parse(JSON.stringify(state));
    var month = ++next.month;
    var budget = next.life;
    var interest = Math.round(budget.debt * C.DEBT_RATE / 12);
    budget.debt += interest;
    var pay = income(state, month, events);
    var living = style(budget.style).living;
    var event = events[month] || null;
    next.cash += pay.net - living + (event ? event.amount : 0);
    var borrowed = Math.max(0, -next.cash);
    var repaid = Math.min(Math.max(0, next.cash), budget.debt);
    budget.debt += borrowed - repaid;
    next.cash += borrowed - repaid;
    budget.taxPaid += pay.tax + pay.bonusTax;
    if (budget.debt > config.MAX_MONEY || budget.taxPaid > config.MAX_MONEY) return state;

    var no = next.trades.reduce(function (max, trade) { return Math.max(max, trade.no); }, 0);
    var plan = budget.plan.map(function (order) {
      var id = order.productId;
      var price = marketLib.priceAt(market, id, month);
      var cost = price * order.qty;
      var holding = next.holdings[id] || { qty: 0, cost: 0 };
      var bought = budget.debt === 0 && (!allowed || allowed.includes(id)) &&
        cost <= next.cash && holding.qty + order.qty <= config.MAX_QTY &&
        holding.cost + cost <= config.MAX_MONEY;
      if (bought) {
        next.cash -= cost;
        holding.qty += order.qty;
        holding.cost += cost;
        next.holdings[id] = holding;
        next.trades.push({
          no: ++no, month: month, side: 'buy', productId: id, qty: order.qty, price: price,
          reasons: [data.AUTO_REASON.id], note: '', reflection: '', auto: true
        });
      }
      return { productId: id, qty: order.qty, price: price, bought: bought };
    });
    budget.ledger.push({
      month: month, gross: pay.gross, tax: pay.tax, insurance: pay.insurance, bonus: pay.bonus,
      living: living, event: event && { id: event.id, amount: event.amount },
      interest: interest, repaid: repaid, borrowed: borrowed, plan: plan
    });
    var worth = netWorth(next, market);
    if (worth + budget.debt > config.MAX_MONEY) return state;
    next.assetHistory[month] = worth;
    next.finished = month >= next.months;
    return next;
  }

  function setPlan(state, plan) {
    if (!isLife(state) || !state.life) return { ok: false, error: 'mode' };
    if (!Array.isArray(plan) || plan.length > C.PLAN_MAX) return { ok: false, error: 'plan' };
    var ids = new Set();
    var orders = [];
    for (var order of plan) {
      if (!order || typeof order.productId !== 'string' || !data.product(order.productId) ||
          !Number.isInteger(order.qty) || order.qty < 1 || order.qty > C.PLAN_QTY_MAX ||
          ids.has(order.productId)) return { ok: false, error: 'plan' };
      ids.add(order.productId);
      orders.push({ productId: order.productId, qty: order.qty });
    }
    return { ok: true, state: Object.assign({}, state, { life: Object.assign({}, state.life, { plan: orders }) }) };
  }

  function netWorth(state, market, month) {
    var m = month === undefined ? state.month : month;
    return Object.keys(state.holdings).reduce(function (total, id) {
      return total + state.holdings[id].qty * marketLib.priceAt(market, id, m);
    }, state.cash - (isLife(state) ? state.life.debt : 0));
  }

  function emergencyMonths(state) {
    return Math.round(state.cash / style(state.life.style).living * 10) / 10;
  }

  function summary(state, market) {
    var budget = state.life;
    var result = {
      months: state.month, income: 0, living: 0, events: 0, taxPaid: budget.taxPaid,
      saleTax: budget.saleTax || 0, planSpent: 0, planValue: 0, debt: budget.debt,
      netWorth: netWorth(state, market)
    };
    budget.ledger.forEach(function (row) {
      var bonus = deductions(row.bonus);
      result.income += row.gross + row.bonus - row.tax - row.insurance - bonus.tax - bonus.insurance;
      result.living += row.living;
      result.events += row.event ? row.event.amount : 0;
    });
    var positions = {};
    state.trades.forEach(function (trade) {
      var holding = positions[trade.productId] || { qty: 0, autoQty: 0 };
      if (trade.side === 'buy') {
        holding.qty += trade.qty;
        if (trade.auto) {
          holding.autoQty += trade.qty;
          result.planSpent += trade.qty * trade.price;
        }
      } else if (holding.qty > 0) {
        // 売った分には、売る直前の保有数量と同じ割合で積立分が含まれる。
        holding.autoQty *= (holding.qty - trade.qty) / holding.qty;
        holding.qty -= trade.qty;
      }
      positions[trade.productId] = holding;
    });
    result.planValue = Math.round(Object.keys(positions).reduce(function (value, id) {
      return value + positions[id].autoQty * marketLib.priceAt(market, id, state.month);
    }, 0));
    return result;
  }

  var api = {
    isLife: isLife, style: style, schedule: schedule, income: income, step: step,
    setPlan: setPlan, netWorth: netWorth, emergencyMonths: emergencyMonths, summary: summary
  };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { life: api });
})(typeof self !== 'undefined' ? self : this);

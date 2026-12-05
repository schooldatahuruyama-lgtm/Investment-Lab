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
    // 年利の百分率を使い、月割りした利子を整数演算で四捨五入する。
    var annualPercent = BigInt(Math.round(C.DEBT_RATE * 100));
    var interest = Number((BigInt(budget.debt) * annualPercent + 600n) / 1200n);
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
      var limit = marketLib.product(id, next.market)?.custom ? config.CUSTOM_QTY_MAX : config.MAX_QTY;
      var reason;
      if (next.trades.length >= config.TRADES_MAX) reason = 'trades';
      else if (budget.debt > 0) reason = 'debt';
      else if (cost > next.cash) reason = 'cash';
      else if (holding.qty + order.qty > limit || holding.cost + cost > config.MAX_MONEY) reason = 'limit';
      var bought = price > 0 && !reason && (!allowed || allowed.includes(id));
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
      var record = { productId: id, qty: order.qty, price: price, bought: bought };
      if (reason) record.reason = reason;
      return record;
    });
    budget.ledger.push({
      month: month, gross: pay.gross, tax: pay.tax, insurance: pay.insurance, bonus: pay.bonus,
      living: living, event: event && { id: event.id, amount: event.amount },
      interest: interest, repaid: repaid, borrowed: borrowed, plan: plan, cash: next.cash, debt: budget.debt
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
      if (!order || typeof order.productId !== 'string' || !marketLib.product(order.productId, state.market) ||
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

  function ledgerAmounts(row) {
    var bonus = deductions(row.bonus);
    var tax = row.tax + bonus.tax;
    var insurance = row.insurance + bonus.insurance;
    var plan = row.plan.reduce(function (sum, item) { return sum + (item.bought ? item.qty * item.price : 0); }, 0);
    return { tax: tax, insurance: insurance, plan: plan, net: row.gross + row.bonus - tax - insurance };
  }

  function eventDetails(event) {
    return event && C.EVENTS.find(function (item) { return item.id === event.id; });
  }

  function planFailures(row, spec) {
    var messages = {
      cash: '現金が足りず、今月は買えませんでした',
      debt: '借り入れがあるため、積立はお休みしました',
      limit: '持てる上限に達しているため、今月は買えませんでした',
      trades: '取引の数が上限に達したため、買えませんでした'
    };
    return row ? row.plan.filter(function (item) { return !item.bought; }).map(function (item) {
      var message = Object.hasOwn(messages, item.reason) ? messages[item.reason] : '今月は積立で買えませんでした';
      return marketLib.product(item.productId, spec).name + ' は、' + message;
    }) : [];
  }

  function ledgerHistory(state) {
    return state.life.ledger.slice().reverse().map(function (row) {
      var amounts = ledgerAmounts(row);
      return { month: row.month, net: amounts.net, bonus: row.bonus, living: row.living,
        event: eventDetails(row.event), eventAmount: row.event ? row.event.amount : 0,
        plan: amounts.plan, planFailures: planFailures(row, state.market), cash: row.cash, debt: row.debt };
    });
  }

  function integerSaleGain(state, market, order) {
    var holding = state.holdings[order.productId];
    var price = marketLib.priceAt(market, order.productId, state.month);
    var heldQty = BigInt(holding.qty);
    var gain = (BigInt(price || 0) * heldQty - BigInt(holding.cost)) * BigInt(order.qty);
    return gain;
  }

  function saleGain(state, market, order) {
    var holding = state.holdings[order.productId];
    return Number(integerSaleGain(state, market, order)) / holding.qty;
  }

  function saleTax(state, market, order) {
    var gain = integerSaleGain(state, market, order);
    return gain > 0n ? Number(gain * BigInt(C.GAIN_TAX_PCT) / (100n * BigInt(state.holdings[order.productId].qty))) : 0;
  }

  function summary(state, market) {
    var budget = state.life;
    var result = {
      months: state.month, income: 0, living: 0, events: 0, eventExpenses: 0, eventIncome: 0, taxPaid: budget.taxPaid,
      saleTax: budget.saleTax || 0, planSpent: 0, planValue: 0, debt: budget.debt,
      netWorth: netWorth(state, market)
    };
    budget.ledger.forEach(function (row) {
      result.income += ledgerAmounts(row).net;
      result.living += row.living;
      var amount = row.event ? row.event.amount : 0;
      result.events += amount;
      result.eventExpenses += Math.max(0, -amount);
      result.eventIncome += Math.max(0, amount);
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
    setPlan: setPlan, netWorth: netWorth, emergencyMonths: emergencyMonths, summary: summary, ledgerAmounts: ledgerAmounts,
    eventDetails: eventDetails, planFailures: planFailures, ledgerHistory: ledgerHistory, saleGain: saleGain, saleTax: saleTax
  };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { life: api });
})(typeof self !== 'undefined' ? self : this);

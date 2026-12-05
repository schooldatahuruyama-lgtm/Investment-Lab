// 市場を作る。種（seed）から、価格・ニュース・業績を毎回同じように作り直す。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var config = node ? require('./config.js') : root.InvestLab.config;
  var data = node ? require('./data.js') : root.InvestLab.data;
  var rngLib = node ? require('./rng.js') : root.InvestLab.rng;

  var dataset = node ? require('./dataset.js') : root.InvestLab.dataset;
  var realData = node ? require('./real-data.js') : root.InvestLab.realData;

  function recorded(spec) { return spec && (spec.kind === 'real' || spec.kind === 'replay'); }

  function offers(product, spec) {
    return recorded(spec) ? product.id !== 'x_union' : !product.real;
  }

  function customProduct(item) {
    return { id: item.id, type: 'custom', name: item.name, unit: '口', risk: 3, custom: true,
      desc: '先生が用意した価格の記録です。' };
  }

  function products(spec) {
    var list = data.PRODUCTS.filter(function (item) { return offers(item, spec); });
    return recorded(spec) && Array.isArray(spec.custom) ? list.concat(spec.custom.map(customProduct)) : list;
  }

  function product(id, spec) {
    var item = data.product(id);
    if (item) return offers(item, spec) ? item : undefined;
    if (!recorded(spec) || !Array.isArray(spec.custom)) return undefined;
    var custom = spec.custom.find(function (entry) { return entry && entry.id === id; });
    return custom ? customProduct(custom) : undefined;
  }

  function optionsFor(state) {
    var real = dataset.resolve(state.market, state.months);
    return real && !real.error ? { real: real } : {};
  }

  var MAX_FORCED = 3;

  function normalizeForced(forced, months) {
    var result = {};
    if (!forced || typeof forced !== 'object') return result;
    Object.keys(forced).forEach(function (month) {
      if (!/^(0|[1-9][0-9]*)$/.test(month) || !(Number(month) < months)) return;
      var value = forced[month];
      if (!value || typeof value !== 'object') return;
      var keys = Object.keys(value);
      if (!Array.isArray(value) && !keys.every(function (key, i) { return key === String(i); })) return;
      var ids = [];
      keys.forEach(function (key) {
        if (Array.isArray(value) && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) return;
        var id = value[key];
        if (ids.length < MAX_FORCED && ids.indexOf(id) === -1 &&
            data.NEWS.some(function (tpl) { return tpl.id === id; })) ids.push(id);
      });
      if (ids.length) result[month] = ids;
    });
    return result;
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function roundTo(v, digits) { var p = Math.pow(10, digits || 0); return Math.round(v * p) / p; }

  // ニュースのひな形が、ある商品をふつうならどれだけ動かすか（市場全体の分はふくめない）
  function baseEffect(tpl, product, targetId) {
    var e = tpl.effects || {};
    var total = 0;
    if (product.type === 'stock') {
      if (e.sectors && e.sectors[product.sector]) total += e.sectors[product.sector];
      if (e.self && targetId === product.id) total += e.self;
    } else if (product.type === 'fund') {
      // たくさんの会社を持っているので、業種や 1 社のニュースはうすまる
      var sum = 0;
      var count = Object.keys(data.SECTORS).length;
      if (e.sectors) Object.keys(e.sectors).forEach(function (s) { sum += e.sectors[s]; });
      if (e.self) sum += e.self;
      total += (sum / count) * (product.fundWeight || 1);
    }
    if (e.types && e.types[product.type]) total += e.types[product.type];
    return total;
  }

  function fill(text, name) { return text.split('{name}').join(name || ''); }

  function newsTags(tpl, target) {
    var e = (tpl && tpl.effects) || {};
    return {
      market: !!e.market,
      sectors: e.sectors ? Object.keys(e.sectors) : [],
      types: e.types ? Object.keys(e.types) : [],
      productId: target ? target.id : null
    };
  }

  function appendNews(tpl, random, month, key, forced, items, evs, stocks) {
    var k = random.next() < config.REVERSE_P
      ? random.range(-0.8, 0.1)                           // 出ない、または逆に動く
      : random.range(config.EFFECT_MIN, config.EFFECT_MAX);
    var target = tpl.target === 'stock' ? random.pick(stocks) : null;
    var variant = random.int(0, tpl.title.length - 1);
    var item = {
      key: key,
      id: tpl.id,
      month: month,
      category: tpl.category,
      title: fill(tpl.title[variant], target && target.name),
      body: fill(tpl.body[random.int(0, tpl.body.length - 1)], target && target.name),
      tags: newsTags(tpl, target)
    };
    if (forced) item.forced = true;
    items.push(item);
    evs.push({ tpl: tpl, k: k, targetId: target ? target.id : null });
  }

  function appendRecorded(real, history, news, events) {
    function add(item, like) {
      var tpl = data.NEWS.find(function (entry) { return entry.id === like; });
      item.tags = newsTags(tpl, null);
      var index = item.month + history;
      news[index].push(item);
      if (tpl) events[index].push({ tpl: tpl, k: 1, targetId: null });
    }
    real.events.forEach(function (event, i) {
      add({ key: event.month + '-r-' + i, id: 'real', real: 'event', ym: event.ym, month: event.month,
        category: '実際のできごと', title: event.title, body: event.body }, event.like);
    });
    var previousIndex = dataset.ymIndex(real.start) - history - 1 - dataset.ymIndex(realData.start);
    var previous = realData.series.USD[previousIndex];
    real.series.USD.forEach(function (rate, i) {
      var change = (rate / previous - 1) * 100;
      if (Math.abs(change) >= 4 - 1e-10) {
        var month = i - history;
        var weak = change > 0;
        add({ key: month + '-x', id: 'real_fx', real: 'data', month: month, ym: dataset.ymAdd(real.start, month),
          category: '実際の記録から', title: (weak ? '円安' : '円高') + 'が進む（1 か月で 約 ' + Math.abs(change).toFixed(1) + '%）',
          body: '1 ドル ' + previous + '円 から ' + rate + '円 になりました。' }, weak ? 'yen_weak' : 'yen_strong');
      }
      previous = rate;
    });
  }

  // seed: 種、months: 期間（月）。opts.debug が真なら、ニュースの効果も返す（テスト用）。
  // opts.forced は Phase 2 用（{ 月: [ニュースの id] } で先生がニュースを起こす）。
  function generateMarket(seed, months, opts) {
    opts = opts || {};
    var real = opts.real;
    var spec = real ? { kind: 'real', custom: real.custom } : undefined;
    var H = config.HISTORY;
    var steps = H + months;          // 値動きの回数。価格は steps + 1 個
    var offered = products(spec);
    var stocks = offered.filter(function (p) { return p.type === 'stock'; });

    // --- ニュース ---
    var rNews = rngLib.create(rngLib.derive(seed, 'news'));
    var news = [];                   // news[i] = 月 (i - H) のニュース
    var events = [];                 // events[i] = その月のニュースの効果
    for (var i = 0; i <= steps; i++) {
      var u = rNews.next();
      var count = u < config.NEWS_COUNT_P[0] ? 0 : (u < config.NEWS_COUNT_P[0] + config.NEWS_COUNT_P[1] ? 1 : 2);
      var chosen = [];
      var guard = 0;
      while (chosen.length < count && guard++ < 20) {
        var tpl = rNews.pick(data.NEWS);
        if (chosen.indexOf(tpl) === -1) chosen.push(tpl);
      }
      var items = [];
      var evs = [];
      chosen.forEach(function (tpl, j) {
        appendNews(tpl, rNews, i - H, (i - H) + '-' + j, false, items, evs, stocks);
        if (real && tpl.target !== 'stock') {
          items.pop();
          evs.pop();
        }
      });
      news.push(items);
      events.push(evs);
    }

    if (real) appendRecorded(real, H, news, events);
    var debugEvents = opts.debug ? events.slice() : null;
    var forced = normalizeForced(opts.forced, months);
    Object.keys(forced).forEach(function (month) {
      var index = H + Number(month);
      var forcedEvents = [];
      forced[month].forEach(function (id) {
        if (news[index].some(function (item) { return !item.real && item.id === id; })) return;
        var tpl = data.NEWS.find(function (item) { return item.id === id; });
        var random = rngLib.create(rngLib.derive(seed, 'forced:' + month + ':' + id));
        appendNews(tpl, random, Number(month), month + '-f-' + id, true, news[index], forcedEvents, stocks);
      });
      // 表示順にかかわらず、値動きには同じ順番で効果を足す。
      if (debugEvents) debugEvents[index] = events[index].concat(forcedEvents);
      forcedEvents.sort(function (a, b) { return a.tpl.id < b.tpl.id ? -1 : 1; });
      events[index] = events[index].concat(forcedEvents);
    });

    // --- 金利（定期預金） ---
    var rates = [];
    var rate = config.RATE_START;
    for (i = 0; i <= steps; i++) {
      events[i].forEach(function (ev) {
        if (ev.tpl.effects.rate) rate += ev.tpl.effects.rate * Math.max(ev.k, 0);
      });
      rate = clamp(rate, config.RATE_MIN, config.RATE_MAX);
      rates.push(rate);
    }

    // --- 市場全体の動き ---
    var rM = rngLib.create(rngLib.derive(seed, 'market'));
    var marketMove = [];
    for (i = 0; i < steps; i++) {
      var m = rM.normal() * config.MARKET_SIGMA;
      events[i].forEach(function (ev) { if (ev.tpl.effects.market) m += ev.tpl.effects.market * ev.k; });
      marketMove.push(m);
    }

    // ニュースの効果は、長い目で見ると 0 になるようにならす（ニュースの多い業種だけが得や損をしないように）
    var meanCount = config.NEWS_COUNT_P[1] + 2 * config.NEWS_COUNT_P[2];
    var meanK = (1 - config.REVERSE_P) * (config.EFFECT_MIN + config.EFFECT_MAX) / 2 + config.REVERSE_P * (-0.35);
    var perNews = meanCount * meanK / data.NEWS.length;
    var biasTemplates = real ? data.NEWS.filter(function (tpl) { return tpl.target === 'stock'; }) : data.NEWS;
    var marketBias = 0;
    biasTemplates.forEach(function (tpl) { marketBias += (tpl.effects.market || 0) * perNews; });
    function newsBias(p) {
      var sum = 0;
      biasTemplates.forEach(function (tpl) {
        var own = baseEffect(tpl, p, p.id);
        var other = baseEffect(tpl, p, null);
        sum += tpl.target === 'stock' && p.type === 'stock' ? other + (own - other) / stocks.length : own;
      });
      return sum * perNews + p.beta * marketBias;
    }

    // --- 商品ごとの価格と業績 ---
    var prices = {};
    var earnings = {};
    offered.forEach(function (p) {
      if (p.real) {
        prices[p.id] = real.series[p.real].map(function (rate) { return Math.round(rate * 100); });
        return;
      }
      if (p.custom) {
        prices[p.id] = real.custom.find(function (item) { return item.id === p.id; }).prices.slice();
        return;
      }
      var r = rngLib.create(rngLib.derive(seed, 'p:' + p.id));
      var logs = [0];
      var g = 0;                      // 業績の隠れた値（ゆっくり変わる）
      var reports = [];
      var bias = newsBias(p);
      for (var i = 0; i <= steps; i++) {
        if (p.type === 'stock') {
          g = 0.9 * g + r.normal() * 0.01;
          var month = i - H;
          if (((month % 3) + 3) % 3 === 0) {
            var pct = roundTo(3 + g * 300 + r.normal() * 1.5, 1);
            reports.push({ month: month, growthPct: pct, label: pct >= 7 ? '好調' : (pct <= -1 ? '不調' : 'ふつう') });
          }
        }
        if (i === steps) break;
        var ret;
        if (p.type === 'deposit') {
          ret = Math.log(1 + rates[i] / 12);
        } else {
          var sig = p.idio / Math.sqrt(12);
          ret = p.mu / 12 - (sig * sig) / 2 - bias + p.beta * marketMove[i] + sig * r.normal();
          if (p.type === 'stock') ret += g * 0.25;
          if (p.type === 'crypto' && r.next() < 0.06) ret += r.normal() * 0.3; // まれな急な上下
          events[i].forEach(function (ev) { ret += baseEffect(ev.tpl, p, ev.targetId) * ev.k; });
          ret = clamp(ret, -1.2, 1.2);
        }
        logs.push(logs[i] + ret);
      }
      // 開始の月（月 0）の価格が、決めたはじめの価格になるようにそろえる
      var list = [];
      for (i = 0; i <= steps; i++) {
        var v = p.start * Math.exp(logs[i] - logs[H]);
        v = Math.max(config.PRICE_FLOOR, Math.round(v));
        list.push(v);
      }
      if (p.type === 'deposit') for (i = 1; i <= steps; i++) list[i] = Math.max(list[i], list[i - 1]);
      prices[p.id] = list;
      if (p.type === 'stock') earnings[p.id] = reports;
    });

    var market = { seed: seed, months: months, history: H, prices: prices, news: news, earnings: earnings, rates: rates };
    if (real) market.real = { start: real.start, source: realData.source };
    if (opts.debug) {
      market.debug = debugEvents.map(function (evs, i) {
        return evs.map(function (ev) { return { month: i - H, id: ev.tpl.id, k: ev.k, targetId: ev.targetId, tpl: ev.tpl }; });
      });
    }
    return market;
  }

  // 月（-history 〜 months）の価格
  function priceAt(market, id, month) {
    var list = market.prices[id];
    if (!list) return null;
    var i = clamp(month + market.history, 0, list.length - 1);
    return list[i];
  }

  function changePct(market, id, fromMonth, toMonth) {
    var a = priceAt(market, id, fromMonth);
    var b = priceAt(market, id, toMonth);
    if (!a) return 0;
    return (b / a - 1) * 100;
  }

  // from 〜 to の月の価格の列（グラフ用）
  function series(market, id, fromMonth, toMonth) {
    var out = [];
    for (var m = Math.max(fromMonth, -market.history); m <= Math.min(toMonth, market.months); m++) {
      out.push({ month: m, value: priceAt(market, id, m) });
    }
    return out;
  }

  // ある月のニュース
  function newsAt(market, month) {
    return market.news[month + market.history] || [];
  }

  // その月までに出たニュース（新しい順）。先の月のものは返さない。
  function newsUpTo(market, uptoMonth, fromMonth) {
    var out = [];
    var from = fromMonth === undefined ? -market.history : fromMonth;
    for (var m = Math.min(uptoMonth, market.months); m >= from; m--) out = out.concat(newsAt(market, m));
    return out;
  }

  function related(item, product) {
    var t = item.tags;
    if (t.productId) return t.productId === product.id;
    if (t.types.indexOf(product.type) !== -1) return true;
    if (product.type === 'stock') return t.market || t.sectors.indexOf(product.sector) !== -1;
    if (product.type === 'fund') return t.market;
    return false;
  }

  // 商品に関係するニュース（新しい順）
  function newsFor(market, productId, uptoMonth, spec) {
    var p = product(productId, spec || (market.real && { kind: 'real' }));
    if (!p) return [];
    return newsUpTo(market, uptoMonth).filter(function (item) { return related(item, p); });
  }

  // その月までに出た、いちばん新しい業績
  function latestEarnings(market, productId, uptoMonth) {
    var list = market.earnings[productId] || [];
    var found = null;
    list.forEach(function (r) { if (r.month <= uptoMonth) found = r; });
    return found;
  }

  var api = {
    offers: offers, products: products, product: product, optionsFor: optionsFor,
    MAX_FORCED: MAX_FORCED, normalizeForced: normalizeForced,
    generateMarket: generateMarket, baseEffect: baseEffect, priceAt: priceAt, changePct: changePct,
    series: series, newsAt: newsAt, newsUpTo: newsUpTo, newsFor: newsFor, latestEarnings: latestEarnings
  };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { market: api });
})(typeof self !== 'undefined' ? self : this);

// 画面を組み立て、操作を市場・売買・保存のモジュールにつなぐ。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var C = node ? require('./config.js') : root.InvestLab.config;
  var D = node ? require('./data.js') : root.InvestLab.data;
  var PF = node ? require('./portfolio.js') : root.InvestLab.portfolio;

  function tradeMarks(game, productId) {
    var months = new Map();
    game.trades.forEach(function (t) {
      if (t.productId !== productId) return;
      var index = t.month + C.HISTORY;
      var text = t.side === 'buy' ? '買' : '売';
      months.set(index, months.has(index) && months.get(index) !== text ? '両' : text);
    });
    return Array.from(months, function (entry) { return { index: entry[0], text: entry[1] }; });
  }

  function runOrder(side, game, market, order) {
    return (side === 'sell' ? PF.sell : PF.buy)(game, market, order);
  }

  function checkOrder(input, game, market, productId) {
    var qty = PF.parseQty(input.qtyText);
    var result = runOrder(input.side, game, market, {
      productId: productId, qty: qty, reasons: input.reasons, note: input.note
    });
    return { ok: result.ok, qty: qty, error: result.ok ? null : result.error };
  }

  function newsMonths(game, from) {
    var months = [];
    for (var m = game.month; m >= Math.max(-C.HISTORY, from); m--) months.push(m);
    return months;
  }

  function warnings(valuation) {
    var texts = [];
    if (valuation.maxShare > C.CONCENTRATION_WARN) {
      texts.push('資産の ' + Math.round(valuation.maxShare * 100) + '% が「' + D.product(valuation.maxProductId).name + '」に集まっています。1 つが下がると、全体が大きく下がります。');
    }
    if (valuation.cashShare < 0.05) {
      texts.push('現金がほとんどありません。本当のくらしでは、急に必要になるお金を残しておくことが大切です。');
    }
    return texts;
  }

  function canStart(broken, clearFailed) {
    return !broken || clearFailed;
  }

  function shouldSave(clearFailed) {
    return !clearFailed;
  }

  function resetOutcome(options) {
    return !options.cleared && options.storageWorking ? 'stay' : 'setup';
  }

  function fontUrls(entries) {
    return Array.from(new Set(entries.map(function (entry) {
      return entry.name;
    }).filter(function (url) {
      return url.includes('assets/fonts/') && url.endsWith('.woff2');
    })));
  }

  var api = { _test: { tradeMarks: tradeMarks, checkOrder: checkOrder, newsMonths: newsMonths, warnings: warnings,
    canStart: canStart, shouldSave: shouldSave, resetOutcome: resetOutcome, fontUrls: fontUrls } };
  if (node) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { app: api });
  if (typeof document === 'undefined') return;

  if ('serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    root.addEventListener('load', async function () {
      try {
        await navigator.serviceWorker.register('sw.js');
        var registration = await navigator.serviceWorker.ready;
        registration.active.postMessage({ type: 'prefetch-fonts' });
        await document.fonts.ready;
        var urls = fontUrls(performance.getEntriesByType('resource'));
        registration.active.postMessage({ type: 'cache-fonts', urls: urls });
      } catch {
        // 登録やフォントの保存に失敗しても、アプリはそのまま使える。
      }
    }, { once: true });
  }

  var L = root.InvestLab, MK = L.market, CH = L.chart, F = L.format;
  var yen = F.yen, price = F.price, signYen = F.signYen, monthLabel = F.monthLabel;
  var storage;
  try { storage = root.localStorage; } catch (e) { storage = null; }
  var store = L.store.create(storage);
  var loaded = store.load();
  var broken = !!loaded.broken;
  var clearFailed = false;
  var unavailable = !!loaded.unavailable || (!broken && !store.available());
  var game = loaded.state || null;
  var hasSavedRecord = !!loaded.state;
  var market = game ? MK.generateMarket(game.seed, game.months) : null;
  var ui = { tab: 'home', productId: null, lesson: null, summary: false, dialog: null, newsFrom: 0, notice: '' };
  resetNews();

  function resetNews() { ui.newsFrom = game ? Math.max(0, game.month - 5) : 0; }
  function save(next) {
    game = next;
    var saved = shouldSave(clearFailed) && store.save(game);
    if (saved) hasSavedRecord = true;
    if (!saved && !unavailable) {
      unavailable = true;
      updateNotices();
    }
    return saved;
  }
  function navigate(tab, options) {
    options = options || {};
    ui.tab = tab;
    ui.productId = options.productId || null;
    ui.lesson = options.lesson == null ? null : options.lesson;
    ui.summary = !!options.summary;
    show(true);
  }
  function clearGame() {
    var cleared = !clearFailed && store.clear();
    if (resetOutcome({ cleared: cleared, storageWorking: hasSavedRecord && shouldSave(clearFailed) }) === 'stay') {
      toast('記録を消せなかったので、やり直せませんでした。');
      return;
    }
    if (cleared) {
      hasSavedRecord = false;
      broken = false;
    } else {
      unavailable = true;
      clearFailed = true;
    }
    game = market = null;
    navigate('home');
  }
  function restart() {
    if (root.confirm('今の記録は消えます。はじめからやり直しますか？')) clearGame();
  }
  function finishTutorial(tab) {
    if (!game.tutorialDone) save(Object.assign({}, game, { tutorialDone: true }));
    navigate(tab);
  }

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (tag === 'button') el.type = 'button';
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'click') el.addEventListener('click', attrs[k]);
      else if (k === 'class') el.className = attrs[k];
      else if (k === 'text') el.textContent = attrs[k];
      else if (k === 'style') el.style.cssText = attrs[k];
      else if (attrs[k] === true) el.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function button(cls, label, click, disabled) {
    return h('button', { class: cls, text: label, click: click, disabled: disabled });
  }
  function openProduct(id) { navigate('market', { productId: id }); }
  function table(headings, rows) {
    return h('table', { class: 'tbl num' }, [
      h('thead', {}, [h('tr', {}, headings.map(function (label) { return h('th', { scope: 'col', text: label }); }))]),
      h('tbody', {}, rows.map(function (row) {
        return h('tr', {}, row.map(function (value) { return h('td', { text: value }); }));
      }))
    ]);
  }
  function dataTable(label, points, display) {
    return h('details', { class: 'tablev' }, [
      h('summary', { class: 'table-toggle', text: '表で見る' }),
      table(['月', label], points.map(function (point) { return [point.label, display(point.value)]; }))
    ]);
  }
  function assetPoints() {
    return game.assetHistory.map(function (v, m) { return { label: monthLabel(m), value: v }; });
  }
  function assetChart(el) {
    CH.renderLine(el, {
      label: '資産の推移', points: assetPoints(), format: yen, minStep: 1,
      baseline: { value: game.startCash, label: 'はじめの資金' }
    });
  }
  function assetParts() {
    return val.byType.concat([{ name: '現金', color: '#b6bfcc', share: val.cashShare }]);
  }
  function chg(pct) {
    var change = F.change(pct);
    return h('span', { class: 'chg num ' + change.cls, text: change.text });
  }
  function risk(n) {
    var box = h('span', { class: 'risk', role: 'img', 'aria-label': 'リスク ' + n + ' / 5' });
    for (var i = 1; i <= 5; i++) box.appendChild(h('i', { class: i <= n ? 'on' : '' }));
    return h('span', {}, [box, ' ', h('span', { class: 'row-sub', text: F.riskWord(n) })]);
  }
  var charts = [];
  function chartBox(fn) { var el = h('div'); charts.push(function () { fn(el); }); return el; }
  function card(title, small, kids) {
    return h('section', { class: 'card' }, [title ? h('h2', {}, [title, small ? h('small', { text: small }) : null]) : null].concat(kids));
  }
  function newsItem(n) {
    var tags = [];
    if (n.tags.market) tags.push('市場全体');
    n.tags.sectors.forEach(function (s) { tags.push(D.SECTORS[s]); });
    n.tags.types.forEach(function (t) { tags.push(D.type(t).name); });
    if (n.tags.productId) tags.push(D.product(n.tags.productId).name);
    return h('article', { class: 'news-item' }, [
      h('div', { class: 'news-meta' }, [h('span', { class: 'chip', text: n.category }), h('span', { text: monthLabel(n.month) })]),
      h('h3', { class: 'news-title', text: n.title }),
      h('p', { text: n.body }),
      h('div', { class: 'news-tags', text: '関係しそうな分野：' + tags.join('・') })
    ]);
  }

  // ---- 画面 ----
  var val;

  function home() {
    var parts = assetParts();
    var news = MK.newsAt(market, game.month);
    return [h('h1', { class: 'sr-only', text: 'ホーム' }),
      h('section', { class: 'card hero' }, [
        h('div', {}, [
          h('div', { class: 'hero-label', text: '総資産' }),
          h('div', { class: 'hero-value num' }, [val.total.toLocaleString('ja-JP'), h('small', { text: '円' })]),
          h('div', { class: 'stats' }, [
            h('div', {}, [h('div', { class: 'stat-label', text: 'はじめからの増減' }), h('div', { class: 'stat-value num' }, [signYen(val.pnl) + '　', chg(val.returnPct)])]),
            h('div', {}, [h('div', { class: 'stat-label', text: '現金' }), h('div', { class: 'stat-value num', text: yen(val.cash) })])
          ])
        ]),
        h('div', {}, [
          game.finished ? h('p', { class: 'notice finish-notice', text: 'シミュレーションは終わりました。' }) : null,
          game.finished
            ? button('btn btn-primary btn-big', 'まとめを見る', function () { navigate('home', { summary: true }); })
            : button('btn btn-primary btn-big', '次の月へ進む', advance)
        ])
      ]),
      warnings(val).map(function (message) { return h('p', { class: 'notice', text: message }); }),
      card('今月のニュース', monthLabel(game.month), news.length ? news.map(newsItem) : [h('p', { class: 'empty', text: '今月は大きなニュースはありません。' })]),
      card('資産の推移', null, [
        chartBox(assetChart),
        dataTable('総資産', assetPoints(), yen)
      ]),
      card('資産の分け方', null, [
        chartBox(function (el) { CH.renderStack(el, parts); })
      ]),
      card('持っている商品', null, val.items.length ? [
        h('div', { class: 'rows' }, val.items.map(function (it) {
          var p = D.product(it.productId);
          return h('button', { class: 'row', click: function () { openProduct(p.id); } }, [
            h('div', {}, [
              h('div', { class: 'row-name', text: p.name }),
              h('div', { class: 'row-sub num', text: D.type(p.type).name + '　' + it.qty.toLocaleString('ja-JP') + p.unit })
            ]),
            h('div', { class: 'row-right' }, [
              h('div', { class: 'row-price num', text: yen(it.value) }),
              h('div', { class: 'row-sub num' }, [signYen(it.pnl) + ' ', chg(it.pnlPct)])
            ])
          ]);
        })),
        h('p', { class: 'hint', style: 'margin-top:8px', text: '下の段は、買ったときとくらべた増減です。' })
      ] : [h('p', { class: 'empty', text: 'まだ何も持っていません。「マーケット」で商品を見てみよう。' })]),
      h('div', {}, [button('btn btn-ghost', 'はじめからやり直す', restart)])
    ].flat();
  }

  function advance() {
    save(PF.advance(game, market));
    resetNews();
    show(false);
    document.querySelector('.hero button').focus();
    toast(game.month + 'か月目になりました');
  }

  function marketView() {
    var out = [h('h1', { class: 'page-title', text: 'マーケット' }), h('p', { class: 'lead', text: '商品をえらぶと、説明とグラフが見られます。▲▼ は前の月からの変化です。' })];
    D.TYPES.forEach(function (t) {
      var rows = D.PRODUCTS.filter(function (p) { return p.type === t.id; }).map(function (p) {
        var now = MK.priceAt(market, p.id, game.month);
        return h('button', { class: 'row', click: function () { openProduct(p.id); } }, [
          h('div', {}, [
            h('div', { class: 'row-name', text: p.name }),
            p.sector ? h('div', { class: 'row-sub', text: D.SECTORS[p.sector] }) : null
          ]),
          h('div', { class: 'row-right' }, [
            h('div', { class: 'row-price num', text: price(p, now) }),
            h('div', {}, [chg(MK.changePct(market, p.id, game.month - 1, game.month))])
          ])
        ]);
      });
      out.push(h('section', { class: 'card' }, [
        h('h2', { class: 'group-title' }, [h('span', { class: 'dot', style: 'background:' + t.color }), t.name]),
        h('p', { class: 'row-sub', text: t.desc }),
        h('div', { class: 'rows' }, rows)
      ]));
    });
    return out;
  }

  function detail() {
    var p = D.product(ui.productId);
    var t = D.type(p.type);
    var now = MK.priceAt(market, p.id, game.month);
    var hold = val.items.filter(function (it) { return it.productId === p.id; })[0];
    var points = MK.series(market, p.id, -C.HISTORY, game.month).map(function (s) {
      return { label: monthLabel(s.month), value: s.value };
    });
    var display = function (v) { return price(p, v); };
    var stock = p.type === 'stock';
    var reports = stock ? market.earnings[p.id].filter(function (r) { return r.month <= game.month; }).slice(-4).reverse() : [];
    var description = p.desc;
    if (p.type === 'deposit') {
      description += ' 今の金利は年 ' + (market.rates[game.month + market.history] * 100).toFixed(2) + '% です。';
    }
    var news = MK.newsFor(market, p.id, game.month).slice(0, 5);
    return [
      h('div', {}, [button('btn btn-ghost', '‹ マーケットにもどる', function () { navigate('market'); })]),
      h('section', { class: 'card' }, [
        h('div', { class: 'detail-head' }, [
          h('div', {}, [
            h('div', { class: 'row-sub', text: t.name + (p.sector ? '・' + D.SECTORS[p.sector] : '') }),
            h('h1', { class: 'page-title', text: p.name }),
            h('div', {}, [h('span', { class: 'detail-price num', text: price(p, now) }), h('span', { class: 'row-sub', text: ' / 1' + p.unit + '　前の月から ' }), chg(MK.changePct(market, p.id, game.month - 1, game.month))])
          ]),
          h('div', { class: 'btn-row' }, [button('btn btn-buy btn-big', '買う', function (e) { trade('buy', p, e.currentTarget); }, game.finished),
            button('btn btn-sell btn-big', '売る', function (e) { trade('sell', p, e.currentTarget); }, game.finished || !hold)])
        ]),
        hold ? h('p', { style: 'margin-top:12px;border-top:1px solid var(--line);padding-top:12px' }, ['持っている数 ' + hold.qty + p.unit + '　平均の買値 ' + price(p, hold.avgCost) + '　増減 ' + signYen(hold.pnl) + ' ', chg(hold.pnlPct)]) : null
      ]),
      card('価格の推移', '「買」「売」は自分の取引', [
        chartBox(function (el) {
          CH.renderLine(el, { label: p.name + 'の価格', color: t.color, startIndex: C.HISTORY, marks: tradeMarks(game, p.id),
            points: points, format: display });
        }),
        dataTable('価格', points, display)
      ]),
      h('div', { class: stock ? 'grid-2' : null }, [
        card(stock ? 'どんな会社？' : 'どんな商品？', null, [
          h('dl', { class: 'kv' }, [
            stock ? h('dt', { text: '事業' }) : null, stock ? h('dd', { text: p.business }) : null,
            h('dt', { text: '特徴' }), h('dd', { text: description }),
            h('dt', { text: 'リスク' }), h('dd', {}, [risk(p.risk)])
          ])
        ]),
        stock ? card('業績', '3 か月ごとに発表', [
          h('div', { class: 'earnings-table' }, [
            table(['発表', '売上（前の年とくらべて）', 'ようす'], reports.map(function (r) {
              return [monthLabel(r.month), F.signPct(r.growthPct), r.label];
            }))
          ]),
          h('p', { class: 'row-sub', style: 'margin-top:8px', text: '業績が良くても、株価が上がるとはかぎりません。' })
        ]) : null
      ]),
      card('関係するニュース', null, news.length ? news.map(newsItem) : [h('p', { class: 'empty', text: '関係するニュースはありません。' })])
    ];
  }

  function newsView() {
    var out = [h('h1', { class: 'page-title', text: 'ニュース' }), h('p', { class: 'lead', text: 'ニュースを読んで、どの商品に関係しそうか考えてみよう。ニュースのとおりに価格が動くとはかぎりません。' })];
    newsMonths(game, ui.newsFrom).forEach(function (m) {
      var list = MK.newsAt(market, m);
      out.push(h('div', { class: 'month-head', text: monthLabel(m) + (m === game.month ? '（今月）' : '') }));
      out.push(h('section', { class: 'card' }, list.length ? list.map(newsItem) : [h('p', { class: 'row-sub', text: '大きなニュースはありませんでした。' })]));
    });
    if (ui.newsFrom > -C.HISTORY) {
      out.push(h('div', {}, [button('btn', 'もっと前のニュースを見る', function () {
        ui.newsFrom = Math.max(ui.newsFrom > 0 ? 0 : -C.HISTORY, ui.newsFrom - 6);
        var firstAdded = document.querySelectorAll('.month-head').length;
        show(false);
        focusHeading(document.querySelectorAll('.month-head')[firstAdded]);
      })]));
    }
    return out;
  }

  function journal() {
    var out = [h('h1', { class: 'page-title', text: '記録' }), h('p', { class: 'lead', text: '自分の判断と、そのあとの結果を見くらべよう。うまくいった・いかなかった、の両方から学べます。' })];
    if (!game.trades.length) out.push(h('p', { class: 'empty', text: 'まだ取引がありません。売買をすると、理由と結果がここに残ります。' }));
    game.trades.slice().reverse().forEach(function (t) {
      var p = D.product(t.productId);
      var o = PF.tradeOutcome(game, market, t);
      var reflectionId = 'reflection-' + t.no;
      var reflection = h('textarea', { id: reflectionId, maxlength: C.NOTE_MAX, placeholder: 'ここに書く' });
      reflection.value = t.reflection;
      var amount = positionValue(p.id, t.qty, t.month);
      out.push(h('section', { class: 'card trade' }, [
        h('div', { class: 'trade-head' }, [
          h('span', { class: 'side ' + t.side, text: t.side === 'buy' ? '買った' : '売った' }),
          h('span', { class: 'trade-what', text: p.name }),
          h('span', { class: 'row-sub num', text: monthLabel(t.month) + '　' + t.qty.toLocaleString('ja-JP') + p.unit + ' × ' + price(p, t.price) + ' = ' + yen(amount) })
        ]),
        h('div', {}, [h('div', { class: 'stat-label', text: 'そのときの理由' }), h('div', { class: 'chips', style: 'margin:4px 0' }, t.reasons.map(function (id) {
          var reason = D.REASONS.find(function (r) { return r.id === id; });
          return reason ? h('span', { class: 'chip', text: reason.label }) : null;
        })), t.note ? h('p', { class: 'quote', text: t.note }) : null]),
        h('div', { class: 'outcome num' }, o.monthsPassed === 0 ? [
          h('div', { class: 'stat-label', text: 'そのあとの値動き' }),
          h('div', { text: 'まだ月が進んでいません。' })
        ] : [
          h('div', { class: 'stat-label', text: 'そのあとの値動き（' + o.monthsPassed + 'か月）' }),
          h('div', {}, [price(p, o.thenPrice) + ' → ' + price(p, o.nowPrice) + '　', chg(o.changePct)])
        ]),
        h('div', {}, [
          h('label', { class: 'field-label', for: reflectionId, text: 'ふり返り（予想とくらべてどうだった？ 次はどうする？）' }),
          reflection,
          h('div', { class: 'btn-row', style: 'justify-content:flex-end;margin-top:6px' }, [button('btn', '保存する', function () {
            var saved = save(PF.setReflection(game, t.no, reflection.value));
            toast(saved ? 'ふり返りを保存しました' : 'この端末には保存できませんでした。画面を閉じると消えます。');
          })])
        ])
      ]));
    });
    return out;
  }

  function learn() {
    return [
      h('h1', { class: 'page-title', text: 'まなぶ' }),
      h('p', { class: 'lead', text: 'はじめての人は 1 から順に読もう。いつでも読み直せます。' }),
      h('div', { class: 'lesson-list' }, D.TUTORIAL.map(function (l, i) {
        return h('button', { class: 'lesson-card', click: function () { navigate('learn', { lesson: i }); } }, [h('span', { class: 'lesson-no', text: String(i + 1) }), h('span', {}, [h('span', { class: 'row-name', text: l.title }), h('br'), h('span', { class: 'row-sub', text: l.lead })])]);
      })),
      card('ことばの説明', null, [h('dl', { class: 'glossary' }, [].concat.apply([], D.GLOSSARY.map(function (g) { return [h('dt', { text: g.term }), h('dd', { text: g.desc })]; })))])
    ];
  }

  function lesson() {
    var i = ui.lesson;
    var l = D.TUTORIAL[i];
    var last = i === D.TUTORIAL.length - 1;
    return [
      game.tutorialDone ? null : h('div', {}, [button('btn', 'とばしてホームへ', function () { finishTutorial('home'); })]),
      h('div', {}, [button('btn btn-ghost', '‹ まなぶ にもどる', function () { navigate('learn'); })]),
      h('section', { class: 'card' }, [
        h('div', { class: 'row-sub', text: 'ステップ ' + (i + 1) + ' / ' + D.TUTORIAL.length }),
        h('h1', { class: 'page-title', text: l.title }),
        h('p', { class: 'lead', style: 'margin-bottom:12px', text: l.lead }),
        h('div', { class: 'lesson-body' }, l.body.map(function (b) { return h('p', { text: b }); }).concat([h('p', { class: 'point', text: l.point })])),
        h('div', { class: 'btn-row', style: 'justify-content:space-between;margin-top:16px' }, [button('btn', '‹ 前へ', function () { navigate('learn', { lesson: i - 1 }); }, i === 0),
          button('btn btn-primary', last ? 'マーケットを見る' : '次へ ›', function () {
            if (last) finishTutorial('market');
            else navigate('learn', { lesson: i + 1 });
          })])
      ])
    ];
  }

  function summary() {
    var counts = PF.reasonCounts(game);
    var max = Math.max.apply(null, counts.map(function (c) { return c.count; }).concat([1]));
    var parts = assetParts();
    var written = game.trades.filter(function (t) { return t.reflection.trim(); });
    return [
      h('h1', { class: 'page-title', text: 'まとめ' }),
      h('p', { class: 'lead', text: game.months + ' か月のシミュレーションが終わりました。大切なのは金額の大きさではなく、どう考えて、何を学んだかです。' }),
      h('section', { class: 'card' }, [
        h('h2', { text: 'あなたの取り組み' }),
        h('div', { class: 'stats' }, [
          h('div', {}, [h('div', { class: 'stat-label', text: '取引の回数' }), h('div', { class: 'stat-value num', text: game.trades.length + ' 回' })]),
          h('div', {}, [h('div', { class: 'stat-label', text: '持っている商品の種類' }), h('div', { class: 'stat-value num', text: val.byType.length + ' 種類' })]),
          h('div', {}, [h('div', { class: 'stat-label', text: 'ふり返りを書いた数' }), h('div', { class: 'stat-value num', text: written.length + ' / ' + game.trades.length })])
        ])
      ]),
      card('えらんだ理由', '取引のときにえらんだ回数', [
        h('div', { class: 'bar-list' }, counts.map(function (c) {
          return h('div', { class: 'bar-item' }, [h('span', { text: c.label }), h('span', { class: 'bar-track' }, [h('span', { style: 'width:' + (c.count / max * 100) + '%' })]), h('span', { class: 'num', text: c.count + ' 回' })]);
        }))
      ]),
      card('資産の分け方（最後の月）', null, [chartBox(function (el) { CH.renderStack(el, parts); })]),
      card('資産の推移', '参考：最後の総資産 ' + yen(val.total), [
        chartBox(assetChart),
        dataTable('総資産', assetPoints(), yen)
      ]),
      card('考えてみよう', null, [h('ul', { class: 'questions' }, [
        'いちばん「予想どおり」だった判断と、「予想とちがった」判断はどれですか。それはなぜですか。',
        'ニュースは価格の動きにどのくらい役に立ちましたか。',
        'もう一度やるなら、資産の分け方をどう変えますか。',
        '本当のお金だったら、生活に必要なお金はどのくらい残しておきますか。'
      ].map(function (q) { return h('li', { text: q }); }))]),
      written.length ? card('書いたふり返り', null, written.slice().reverse().map(function (t) {
        return h('div', { class: 'trade' }, [
          h('div', { class: 'row-sub', text: D.product(t.productId).name + '　' + monthLabel(t.month) }),
          h('p', { class: 'quote', text: t.reflection })
        ]);
      })) : null,
      h('div', { class: 'btn-row' }, [
        button('btn', 'ホームにもどる', function () { navigate('home'); }),
        button('btn', '記録を見る', function () { navigate('journal'); }),
        button('btn btn-primary', 'はじめからやり直す', restart)
      ])
    ];
  }

  function setup() {
    function choice(name, value, label, small, checked) {
      return h('label', { class: 'choice' }, [h('input', { type: 'radio', name: name, value: value, checked: checked }), h('span', {}, [label, small ? h('small', { text: small }) : null])]);
    }
    return [h('div', { class: 'setup', style: 'display:grid;gap:16px' }, [
      h('h1', { class: 'page-title', text: '投資を体験してみよう' }),
      h('p', { class: 'lead', text: '仮想のお金を使って、架空の市場で投資を体験します。ニュースを読み、理由を考えて決め、結果から学びましょう。' }),
      h('p', { class: 'notice', text: 'これは学習用のシミュレーションです。本物のお金は使いません。出てくる会社や商品は、すべて架空のものです。' }),
      h('section', { class: 'card', style: 'display:grid;gap:16px' }, [
        h('div', {}, [h('span', { class: 'field-label', text: '期間（1 回進めると 1 か月たちます）' }), h('div', { class: 'choices' }, C.PERIODS.map(function (months) { return choice('period', months, F.periodLabel(months), months + ' 回', months === C.DEFAULT_PERIOD); }))]),
        h('div', {}, [h('span', { class: 'field-label', text: 'はじめの資金' }), h('div', { class: 'choices' }, C.CASHES.map(function (cash) { return choice('cash', cash, F.cashLabel(cash), null, cash === C.DEFAULT_CASH); }))]),
        button('btn btn-primary btn-big', 'はじめる', function () {
          var months = Number(document.querySelector('input[name="period"]:checked').value);
          var cash = Number(document.querySelector('input[name="cash"]:checked').value);
          var next = PF.newGame({ seed: L.rng.randomSeed(), months: months, cash: cash });
          market = MK.generateMarket(next.seed, next.months);
          save(next);
          resetNews();
          navigate('learn', { lesson: 0 });
        }, !canStart(broken, clearFailed))
      ]),
      h('p', { class: 'row-sub', text: '記録はこの端末の中だけに保存されます。名前や番号は入力しません。' })
    ])];
  }

  var TABS = [
    ['home', '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', 'ホーム'],
    ['market', '<path d="M4 19h16M5 15l4-5 4 3 6-8"/>', 'マーケット'],
    ['news', '<path d="M5 5h14v14H5zM8 9h8M8 12.5h8M8 16h5"/>', 'ニュース'],
    ['journal', '<path d="M6 4h9l3 3v13H6zM9 10h6M9 13.5h6M9 17h3"/>', '記録'],
    ['learn', '<path d="M12 6c-2-1.5-5-1.5-8 0v12c3-1.5 6-1.5 8 0 2-1.5 5-1.5 8 0V6c-3-1.5-6-1.5-8 0zM12 6v12"/>', 'まなぶ']
  ];

  function trade(side, p, opener) {
    if (ui.dialog) return;
    clearToast();
    var dialog = { side: side, productId: p.id, no: PF.nextNo(game) };
    ui.dialog = dialog;
    var buying = side === 'buy';
    var verb = buying ? '買う' : '売る';
    var hold = game.holdings[p.id];
    var max = buying ? PF.maxBuy(game, market, p.id) : Math.min(hold.qty, C.MAX_QTY);
    var qtyInput = h('input', { id: 'trade-qty', class: 'qty-input', inputmode: 'numeric', value: '1' });
    var note = h('textarea', { id: 'trade-note', maxlength: C.NOTE_MAX, placeholder: '例：円高のニュースを読んで、原料を安く買えると思ったから。' });
    var checks = D.REASONS.map(function (r) { return h('input', { type: 'checkbox', value: r.id }); });
    var amount = h('span');
    var cash = h('span');
    var counter = h('div', { class: 'counter' });
    var error = h('div', { class: 'error', 'aria-live': 'polite' });
    var confirm = button('btn btn-' + side + ' btn-big', 'この内容で' + verb, submit);
    var minus = h('button', { class: 'btn', text: '−', 'aria-label': '1 へらす', click: function () { step(-1); } });
    var plus = h('button', { class: 'btn', text: '＋', 'aria-label': '1 ふやす', click: function () { step(1); } });
    var sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'trade-title' }, [
      h('h2', { id: 'trade-title' }, [h('span', { class: 'side ' + side, text: verb }), ' ' + p.name]),
      h('div', {}, [
        h('label', { class: 'field-label', for: 'trade-qty', text: '数量（' + p.unit + '）　最大 ' + max.toLocaleString('ja-JP') + p.unit + (buying ? 'まで買えます' : 'まで売れます') }),
        h('div', { class: 'qty' }, [minus, qtyInput, plus])
      ]),
      h('div', { class: 'calc num' }, [
        calcRow('1' + p.unit + 'の価格', h('span', { text: price(p, MK.priceAt(market, p.id, game.month)) })),
        buying ? null : calcRow('持っている数', h('span', { text: hold.qty.toLocaleString('ja-JP') + p.unit })),
        buying ? null : calcRow('平均の買値', h('span', { text: price(p, hold.avgCost) })),
        calcRow(verb + '金額', amount, 'total'),
        calcRow(buying ? '買ったあとの現金' : '売ったあとの現金', cash)
      ]),
      h('div', {}, [
        h('span', { class: 'field-label', text: (buying ? 'なぜ買いますか？' : 'なぜ売りますか？') + '（1 つ以上えらぶ）' }),
        h('div', { class: 'reasons' }, D.REASONS.map(function (r, i) {
          return h('label', { class: 'reason' }, [checks[i], r.label]);
        }))
      ]),
      h('div', {}, [
        h('label', { class: 'field-label', for: 'trade-note', text: 'くわしい理由（書くと、あとでふり返りやすくなります）' }),
        note, counter
      ]),
      error,
      h('div', { class: 'btn-row', style: 'justify-content:flex-end' }, [button('btn', 'やめる', close), confirm])
    ]);
    var overlay = h('div', { class: 'overlay' }, [sheet]);
    var app = document.querySelector('.app');
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.addEventListener('input', update);
    overlay.addEventListener('keydown', handleKeys);
    app.inert = true;
    app.after(overlay);
    update();
    qtyInput.focus();

    function calcRow(label, value, cls) {
      return h('div', { class: cls }, [h('span', { text: label }), value]);
    }
    function input() {
      return {
        side: side, qtyText: qtyInput.value, note: note.value,
        reasons: checks.filter(function (check) { return check.checked; }).map(function (check) { return check.value; })
      };
    }
    function update() {
      var form = input();
      var checked = checkOrder(form, game, market, p.id);
      var qty = checked.qty;
      var preview;
      if (qty !== null) {
        // 理由を入力する前も、売買と同じ関数で現金の変化を確認する。
        preview = runOrder(side, game, market, { productId: p.id, qty: qty, reasons: [D.REASONS[0].id] });
      }
      var validAmount = preview && preview.ok;
      amount.textContent = qty === null ? '―' : yen(positionValue(p.id, qty, game.month));
      cash.textContent = validAmount ? yen(preview.state.cash) : '―';
      counter.textContent = note.value.length + ' / ' + C.NOTE_MAX;
      confirm.disabled = !checked.ok;
      error.textContent = checked.ok ? '' : F.errorText(checked.error, side);
      minus.disabled = max < 1 || qty === 1;
      plus.disabled = max < 1 || qty >= max;
    }
    function step(delta) {
      var qty = PF.parseQty(qtyInput.value);
      qtyInput.value = String(Math.max(1, Math.min(max, qty === null ? 1 : qty + delta)));
      update();
    }
    function close() {
      ui.dialog = null;
      overlay.remove();
      app.inert = false;
      opener.focus();
    }
    function submit() {
      if (ui.dialog !== dialog) return;
      var form = input();
      var order = { productId: dialog.productId, qty: PF.parseQty(form.qtyText), reasons: form.reasons, note: form.note, no: dialog.no };
      var result = runOrder(dialog.side, game, market, order);
      if (!result.ok) {
        error.textContent = F.errorText(result.error, side);
        return;
      }
      var saved = save(result.state);
      close();
      show(false);
      var replacement = document.querySelector('.detail-head .btn-' + side);
      if (replacement.disabled) replacement = document.querySelector('.detail-head .btn-buy');
      replacement.focus();
      toast(p.name + 'を ' + order.qty.toLocaleString('ja-JP') + p.unit + (buying ? '買いました。' : '売りました。') +
        (saved ? '理由は「記録」に残りました。' : 'この端末には保存できていません。'));
    }
    function handleKeys(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
      if (e.key !== 'Tab') return;
      var controls = sheet.querySelectorAll('button:not(:disabled), input, textarea');
      var first = controls[0];
      var last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  function positionValue(productId, qty, month) {
    var holdings = {};
    holdings[productId] = { qty: qty, avgCost: MK.priceAt(market, productId, month) };
    return PF.valuation({ cash: 0, startCash: game.startCash, holdings: holdings }, market, month).total;
  }

  function updateNotices() {
    var notices = document.querySelector('.app-notices');
    if (!notices) return;
    notices.replaceChildren();
    if (clearFailed) {
      notices.appendChild(h('p', { class: 'notice', role: 'status', text: '記録を消せませんでした。このまま遊べますが、保存はされません。' }));
    } else if (unavailable) {
      notices.appendChild(h('p', { class: 'notice', role: 'status', text: 'この端末では記録を保存できません。画面を閉じると、最初からになります。' }));
    }
    if (!canStart(broken, clearFailed)) {
      notices.appendChild(h('div', { class: 'notice' }, [
        h('p', { text: '保存されていた記録を読みこめませんでした。' }),
        button('btn', '記録を消して、はじめから', clearGame)
      ]));
    }
  }

  function focusHeading(heading, preventScroll) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: preventScroll });
  }

  var screens = { home: home, market: marketView, news: newsView, journal: journal, learn: learn };
  var appRoot = document.getElementById('root');
  var toastTimer;
  var toastRegion = h('div', { role: 'status' });
  appRoot.after(toastRegion);
  function clearToast() {
    clearTimeout(toastTimer);
    ui.notice = '';
    toastRegion.replaceChildren();
  }
  function toast(message) {
    clearTimeout(toastTimer);
    ui.notice = message;
    toastRegion.replaceChildren(h('div', { class: 'toast', text: ui.notice }));
    toastTimer = setTimeout(clearToast, 2500);
  }

  function show(moveFocus) {
    charts = [];
    val = game ? PF.valuation(game, market) : null;
    var screen = !game ? setup : ui.summary ? summary : ui.productId ? detail : ui.lesson !== null ? lesson : screens[ui.tab];
    var main = h('main', { class: 'main', style: game ? '' : 'grid-column:1/-1' }, screen());
    var app = h('div', { class: 'app' }, [
      h('header', { class: 'topbar' }, [
        h('span', { class: 'brand', text: 'Investment Lab' }),
        game ? h('span', { class: 'clock' }, [
          h('strong', { text: game.month + 'か月目' }),
          h('span', { class: 'total', text: '/ 全' + game.months + 'か月' }),
          h('span', { class: 'progress' }, [h('span', { style: 'width:' + (game.month / game.months * 100) + '%' })])
        ]) : null
      ]),
      h('div', { class: 'practice-wrap' }, [
        h('div', { class: 'practice', text: '学習用です。本物のお金は使いません。' }),
        h('div', { class: 'app-notices' })
      ]),
      game ? h('nav', { class: 'nav', 'aria-label': 'メニュー' }, TABS.map(function (t) {
        var ico = h('span', { class: 'ico', 'aria-hidden': 'true' });
        ico.innerHTML = '<svg viewBox="0 0 24 24">' + t[1] + '</svg>';
        return h('button', { 'aria-current': t[0] === ui.tab ? 'page' : null, click: function () { navigate(t[0]); } }, [ico, h('span', { text: t[2] })]);
      })) : null,
      main
    ]);
    appRoot.replaceChildren(app);
    updateNotices();
    drawCharts();
    if (moveFocus) {
      root.scrollTo(0, 0);
      focusHeading(main.querySelector('h1'), true);
    }
  }

  function drawCharts() { charts.forEach(function (draw) { draw(); }); }
  var resizeTimer;
  root.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawCharts, 150);
  });
  show(false);
})(typeof self !== 'undefined' ? self : this);

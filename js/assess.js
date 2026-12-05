// 記録から学習評価の案を作り、先生の修正・クラス集計・CSV を扱う。
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  var C = (node ? require('./config.js') : root.InvestLab.config).ASSESS;
  var D = node ? require('./data.js') : root.InvestLab.data;
  var MK = node ? require('./market.js') : root.InvestLab.market;
  var P = node ? require('./portfolio.js') : root.InvestLab.portfolio;
  var VIEWS = [
    { id: 'knowledge', label: '金融知識' },
    { id: 'analysis', label: '情報分析' },
    { id: 'judgement', label: '判断力' },
    { id: 'diversify', label: '分散投資' },
    { id: 'risk', label: 'リスク管理' },
    { id: 'reflection', label: '振り返り' }
  ];
  var LEVELS = ['A', 'B', 'C'];
  var LEVEL_LABELS = { A: 'よくできている', B: 'できている', C: 'これから' };

  function level(a, b) { return a ? 'A' : b ? 'B' : 'C'; }
  function percent(share) { return Math.round(share * 100) + '%'; }
  function written(text) { return typeof text === 'string' && text.trim() !== ''; }

  function reference(state, value) {
    var ref = {
      total: value.total, returnPct: value.returnPct, trades: state.trades.length,
      reflections: state.trades.filter(function (trade) { return !trade.auto && written(trade.reflection); }).length
    };
    if (value.debt !== undefined) {
      ref.debt = value.debt;
      ref.netWorth = value.netWorth;
    }
    return ref;
  }

  function evaluate(state, market) {
    var trades = state.trades.filter(function (trade) { return !trade.auto; });
    var n = trades.length;
    var types = new Set(state.trades.map(function (trade) { return MK.product(trade.productId, state.market).type; })).size;
    var kinds = new Set(trades.flatMap(function (trade) { return trade.reasons; })).size;
    var noted = trades.filter(function (trade) { return written(trade.note); }).length;
    var news = trades.filter(function (trade) { return trade.reasons.includes('news'); });
    var hit = news.filter(function (trade) {
      return MK.newsFor(market, trade.productId, trade.month, state.market).some(function (item) {
        return item.month >= trade.month - (C.analysisWindow - 1) && item.month <= trade.month;
      });
    }).length;
    var value = P.valuation(state, market);
    var held = value.items.length;
    var safeValue = value.cash, hotValue = 0;
    value.items.forEach(function (item) {
      var product = MK.product(item.productId, state.market);
      if (product.type === 'deposit' || product.type === 'bond') safeValue += item.value;
      if (product.risk === 5) hotValue += item.value;
    });
    var safe = value.total > 0 ? safeValue / value.total : 0;
    var hot = value.total > 0 ? hotValue / value.total : 0;
    var old = trades.filter(function (trade) { return trade.month < state.month; });
    var done = old.filter(function (trade) { return written(trade.reflection); }).length;
    var tutorial = state.tutorialDone ? '終えたか、とばした' : 'まだ';
    var results = [
      [level(types >= C.knowledgeTypesA, types >= C.knowledgeTypesB),
        (state.trades.length ? '売買した商品の種類: ' + types + ' 種類' : 'まだ取引がありません') + '（チュートリアル: ' + tutorial + '）'],
      [level(hit >= C.analysisA, hit >= C.analysisB),
        news.length ? '「経済ニュースを参考にした」取引 ' + news.length + ' 件のうち、関係するニュースが出ていたもの: ' + hit + ' 件'
          : '「経済ニュースを参考にした」取引は、まだありません'],
      [level(n >= C.judgeTradesA && noted / n >= C.judgeNotedA && kinds >= C.judgeKindsA,
        noted >= 1 || kinds >= C.judgeKindsB),
        '理由を文で書いた取引: ' + noted + ' / ' + n + ' 件・使った理由: ' + kinds + ' 種類'],
      [level(held >= C.diversifyHeldA && value.maxShare <= C.diversifyMaxA,
        held >= C.diversifyHeldB && value.maxShare <= C.diversifyMaxB),
        held ? '持っている商品: ' + held + ' つ・いちばん大きい商品の割合: ' + percent(value.maxShare)
          : '商品を持っていません'],
      [level(state.trades.length > 0 && safe >= C.riskSafeA && hot <= C.riskHotA,
        state.trades.length > 0 && safe >= C.riskSafeB && hot <= C.riskHotB),
        state.trades.length ? '現金・預貯金・債券の割合: ' + percent(safe) + '・値動きがとても大きい商品の割合: ' + percent(hot)
          : 'まだ取引がありません'],
      [level(done >= C.reflectCountA && done / old.length >= C.reflectRatioA, done >= 1),
        old.length ? 'ふり返りを書いた取引: ' + done + ' / ' + old.length + ' 件（1 か月以上前の取引のうち）'
          : 'ふり返りを書ける取引は、まだありません']
    ];
    if (value.debt > 0) results[4] = ['C', '借り入れがあります（' + value.debt.toLocaleString('ja-JP') + '円）'];
    return {
      views: VIEWS.map(function (view, i) {
        return Object.assign({}, view, { level: results[i][0], why: results[i][1] });
      }),
      reference: reference(state, value)
    };
  }

  function text(value) { return typeof value === 'string' ? value : ''; }

  function merge(suggestion, saved) {
    saved = saved || {};
    return {
      views: suggestion.views.map(function (view) {
        var edit = (saved.views && saved.views[view.id]) || {};
        var chosen = LEVELS.includes(edit.level) ? edit.level : view.level;
        return Object.assign({}, view, {
          level: chosen, suggested: view.level, edited: chosen !== view.level,
          memo: text(edit.memo).slice(0, C.MEMO_MAX)
        });
      }),
      comment: text(saved.comment).slice(0, C.MEMO_MAX)
    };
  }

  function pack(viewsInput, comment, suggestion, now) {
    var saved = { views: {}, updatedAt: now };
    var invalid = { error: 'invalid' };
    comment = text(comment).trim();
    if (comment.length > C.MEMO_MAX) return invalid;
    if (comment) saved.comment = comment;
    for (var id of Object.keys(viewsInput)) {
      var view = suggestion.views.find(function (item) { return item.id === id; });
      var input = viewsInput[id];
      if (!view || !input || typeof input !== 'object' || Array.isArray(input) ||
          (input.level !== undefined && !LEVELS.includes(input.level))) return invalid;
      var memo = text(input.memo).trim();
      if (memo.length > C.MEMO_MAX) return invalid;
      var edit = {};
      if (input.level !== undefined && input.level !== view.level) edit.level = input.level;
      if (memo) edit.memo = memo;
      if (Object.keys(edit).length) saved.views[id] = edit;
    }
    return Object.keys(saved.views).length || comment ? saved : null;
  }

  function classSummary(list) {
    var count = list.length;
    var levels = VIEWS.map(function (view) { return Object.assign({}, view, { A: 0, B: 0, C: 0 }); });
    var reasons = P.reasonCounts({ trades: [] });
    var types = D.TYPES.filter(function (type) {
      return type.id !== 'custom' || list.some(function (entry) {
        return MK.products(entry.state.market).some(function (product) { return product.custom; });
      });
    });
    var holdings = types.map(function (type) { return { type: type.id, label: type.name, share: 0 }; });
    var cash = { type: 'cash', label: '現金', share: 0 };
    holdings.push(cash);
    var trades = 0;
    list.forEach(function (entry) {
      trades += entry.state.trades.length;
      entry.evaluation.views.forEach(function (view, i) { levels[i][view.level]++; });
      P.reasonCounts(entry.state).forEach(function (reason, i) { reasons[i].count += reason.count; });
      var value = P.valuation(entry.state, entry.market);
      cash.share += value.cashShare;
      value.byType.forEach(function (item) {
        holdings.find(function (holding) { return holding.type === item.type; }).share += item.share;
      });
    });
    if (count) holdings.forEach(function (holding) { holding.share /= count; });
    return { count: count, levels: levels, reasons: reasons, trades: trades, holdings: holdings };
  }

  function csvCell(value) {
    if (value == null) return '';
    if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(1);
    var cell = String(value);
    if (/^[=+@\t\r\n-]/.test(cell)) cell = "'" + cell;
    return /[,"\r\n]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell;
  }

  function csv(rows) {
    return '\uFEFF' + rows.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  function bySeat(list) {
    return list.slice().sort(function (a, b) { return a.no - b.no; });
  }

  function csvStudents(list, meta) {
    var header = ['出席番号', '今の月', '取引の数', 'ふり返りの数', '総資産（参考）', 'はじめからの増減%（参考）'];
    VIEWS.forEach(function (view) { header.push(view.label, view.label + '（案）', view.label + '（メモ）'); });
    header.push('全体のメモ');
    var rows = bySeat(list).map(function (entry) {
      var ref = reference(entry.state, P.valuation(entry.state, entry.market));
      var row = [entry.no, entry.state.month, ref.trades, ref.reflections, ref.total, ref.returnPct];
      entry.evaluation.views.forEach(function (view) { row.push(view.level, view.suggested, view.memo); });
      row.push(entry.evaluation.comment);
      return row;
    });
    return csv([header].concat(rows));
  }

  function csvTrades(list, meta) {
    var rows = [['出席番号', '月', '売買', '商品', '種類', '数量', '価格', '金額', '理由', '理由の文', 'そのあとの値動き%', 'ふり返り']];
    bySeat(list).forEach(function (entry) {
      entry.state.trades.slice().sort(function (a, b) { return a.no - b.no; }).forEach(function (trade) {
        var product = MK.product(trade.productId, entry.state.market);
        var reasons = trade.auto ? D.AUTO_REASON.label : trade.reasons.map(function (id) {
          return D.REASONS.find(function (reason) { return reason.id === id; }).label;
        }).join('／');
        var amount = trade.qty * trade.price;
        rows.push([
          entry.no, trade.month, trade.side === 'buy' ? '買った' : '売った', product.name,
          D.type(product.type).name, trade.qty, product.custom ? String(trade.price) : trade.price,
          product.custom ? String(amount) : amount, reasons, trade.note,
          P.tradeOutcome(entry.state, entry.market, trade).changePct, trade.reflection
        ]);
      });
    });
    return csv(rows);
  }

  function csvName(meta, kind, now) {
    var local = new Date(now);
    var date = String(local.getFullYear()).padStart(4, '0') +
      String(local.getMonth() + 1).padStart(2, '0') + String(local.getDate()).padStart(2, '0');
    return 'investlab_' + meta.code + '_' + kind + '_' + date + '.csv';
  }

  var api = {
    VIEWS: VIEWS, LEVELS: LEVELS, LEVEL_LABELS: LEVEL_LABELS, evaluate: evaluate, merge: merge,
    pack: pack, classSummary: classSummary, csvStudents: csvStudents, csvTrades: csvTrades,
    csvCell: csvCell, csvName: csvName
  };
  if (node) module.exports = api;
  else root.InvestLab.assess = api;
})(typeof self !== 'undefined' ? self : this);

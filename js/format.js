// 画面で使う金額・割合・月などの表示をそろえる。
(function (root) {
  'use strict';

  var node = typeof module !== 'undefined' && module.exports;
  var C = node ? require('./config.js') : root.InvestLab.config;
  var DS = node ? require('./dataset.js') : root.InvestLab.dataset;
  var MARKET_NAMES = { fiction: '架空の市場', real: '現実の市場', replay: '過去の再現' };

  function marketName(spec) {
    return spec && spec.start ? MARKET_NAMES[spec.kind] + '（' + DS.ymLabel(spec.start) + 'から）' : '';
  }

  function calendarMonth(spec, month) {
    return spec && spec.start ? DS.ymLabel(DS.ymAdd(spec.start, month)) : '';
  }

  function datedMonth(month, spec) {
    var date = calendarMonth(spec, month);
    return date ? (month < 0 ? date : monthLabel(month) + '・' + date) : monthLabel(month);
  }

  function marketSource(spec) {
    var end = spec && spec.extra ? spec.extra.end : DS.bundledEnd;
    var note = '為替（米ドル・ユーロ・オーストラリアドル）は実際の記録です（ヨーロッパ中央銀行の参考レート。' +
      DS.ymLabel(end) + 'まで）。会社と株価は架空です。特定の商品をすすめるものではありません。';
    return note + (spec && spec.custom ? spec.custom.map(function (item) {
      return '「' + item.name + '」は先生が用意した価格です。';
    }).join('') : '');
  }

  function marketPicker(h, getMonths, onChange) {
    var kind = 'fiction', start = C.REPLAY[0].start;
    var descriptions = { real: '最近の為替の記録', replay: '時期をえらぶ' };
    var periods = h('fieldset', { hidden: true, style: 'border:0;padding:0;margin:0;min-width:0' });
    var note = h('p', { class: 'source-note', hidden: true });
    var radio = h('fieldset', { style: 'border:0;padding:0;margin:0;min-width:0' }, [
      h('legend', { class: 'field-label', text: '市場' }),
      h('div', { class: 'choices' }, C.MARKETS.map(function (id) {
        return h('label', { class: 'choice' }, [
          h('input', { type: 'radio', name: 'market', value: id, checked: id === kind }),
          h('span', {}, [h('span', { text: MARKET_NAMES[id] }), descriptions[id] ? h('small', { text: descriptions[id] }) : null])
        ]);
      }))
    ]);
    function read() {
      if (kind === 'real') return DS.latestSpec(getMonths());
      if (kind === 'replay') return start ? { kind: kind, start: start } : null;
    }
    function update() {
      periods.hidden = kind !== 'replay';
      note.hidden = kind === 'fiction';
      if (!periods.hidden) {
        var items = C.REPLAY.map(function (item) {
          return { item: item, check: DS.validateSpec({ kind: 'replay', start: item.start }, getMonths()) };
        });
        if (!items.some(function (entry) { return entry.item.start === start && entry.check.ok; })) {
          var first = items.find(function (entry) { return entry.check.ok; });
          start = first ? first.item.start : null;
        }
        periods.replaceChildren(h('legend', { class: 'field-label', text: '再現する時期' }),
          h('div', { class: 'choices replay-choices' }, items.map(function (entry) {
            var item = entry.item;
            return h('label', { class: 'choice' }, [
              h('input', { type: 'radio', name: 'replay', value: item.start, checked: start === item.start, disabled: !entry.check.ok }),
              h('span', {}, [h('span', { text: DS.ymLabel(item.start) + 'から' }), h('small', { text: item.label }),
                entry.check.ok ? null : h('small', { text: entry.check.reason })])
            ]);
          })));
      }
      if (!note.hidden) note.textContent = marketSource();
      onChange(read());
    }
    radio.addEventListener('change', function (event) {
      kind = event.target.value;
      update();
    });
    periods.addEventListener('change', function (event) {
      start = event.target.value;
      onChange(read());
    });
    return { element: h('div', { class: 'market-picker' }, [radio, periods, note]), read: read, update: update };
  }

  function yen(value, digits = 0) {
    return value.toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + '円';
  }
  function price(product, value) { return yen(value, product.digits); }
  function signYen(value) { return (value > 0 ? '+' : value < 0 ? '−' : '±') + yen(Math.abs(value)); }
  function change(pct) {
    if (Math.abs(pct) < 0.05) return { cls: 'flat', text: '― 0.0%' };
    return { cls: pct > 0 ? 'up' : 'down', text: (pct > 0 ? '▲ +' : '▼ −') + Math.abs(pct).toFixed(1) + '%' };
  }
  function monthLabel(month) { return month === 0 ? '開始' : month > 0 ? month + 'か月目' : -month + 'か月前'; }
  function signPct(value) { return (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(1) + '%'; }
  function riskWord(n) { return ['', 'とても小さい', '小さい', '中くらい', '大きい', 'とても大きい'][n]; }
  function periodLabel(months) { return months / 12 + ' 年'; }
  function cashLabel(value) { return (value / 10000).toLocaleString('ja-JP') + '万円'; }

  var errors = {
    cash: '現金が足りません。数量をへらしてください。',
    qty: '数量は 1 以上の整数で入れてください。',
    holding: '持っている数より多くは売れません。',
    reason: '理由を 1 つ以上えらんでください。',
    note: '「その他」をえらんだときは、くわしい理由を書いてください。',
    finished: 'シミュレーションが終わったので、取引できません。',
    product: '商品が見つかりませんでした。',
    duplicate: 'この取引はもう記録されています。'
  };
  function errorText(code, side) {
    if (Object.prototype.hasOwnProperty.call(errors, code)) return errors[code];
    return side === 'buy' ? '買うことができませんでした。' : side === 'sell' ? '売ることができませんでした。' : '取引できませんでした。';
  }

  function shouldReloadOnUpdate({ hadController, interacted, lastReload, now }) {
    return hadController && !interacted && (!Number.isFinite(lastReload) || now - lastReload > 10000);
  }

  var api = {
    yen: yen, price: price, signYen: signYen, change: change, monthLabel: monthLabel,
    signPct: signPct, riskWord: riskWord, periodLabel: periodLabel, cashLabel: cashLabel, errorText: errorText,
    marketName: marketName, calendarMonth: calendarMonth, datedMonth: datedMonth, marketSource: marketSource, marketPicker: marketPicker,
    shouldReloadOnUpdate: shouldReloadOnUpdate
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { format: api });
})(typeof self !== 'undefined' ? self : this);

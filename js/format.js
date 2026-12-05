// 画面で使う金額・割合・月などの表示をそろえる。
(function (root) {
  'use strict';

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
    shouldReloadOnUpdate: shouldReloadOnUpdate
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { format: api });
})(typeof self !== 'undefined' ? self : this);

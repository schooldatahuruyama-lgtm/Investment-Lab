// 暫定の数値をまとめる。変えるときはここだけを直す。
(function (root) {
  'use strict';
  var api = {
    STORE_KEY: 'investlab.v1',
    HISTORY: 12,                      // 開始前に用意する過去の月数
    PERIODS: [12, 36, 60],            // 選べる期間（月）
    DEFAULT_PERIOD: 36,
    CASHES: [100000, 1000000, 3000000], // 選べるはじめの資金（円）
    DEFAULT_CASH: 1000000,
    NEWS_COUNT_P: [0.25, 0.55, 0.20], // ニュースが 0・1・2 本になる確率
    EFFECT_MIN: 0.2,                  // ニュースの効果の倍率の幅
    EFFECT_MAX: 1.8,
    REVERSE_P: 0.15,                  // 効果が出ない・逆に動く確率
    MARKET_SIGMA: 0.04,               // 市場全体の 1 か月のゆれ
    RATE_START: 0.002,                // 定期預金のはじめの金利（年）
    RATE_MIN: 0.0005,
    RATE_MAX: 0.03,
    NOTE_MAX: 200,                    // 理由・ふり返りの文字数の上限
    PRICE_FLOOR: 1,                   // 価格の下限（円）
    MAX_MONEY: 1e12,                 // 保存する金額の上限（円）
    MAX_QTY: 10000000,                // 1 回の数量の上限
    CONCENTRATION_WARN: 0.6,          // 1 商品がこの割合をこえたら知らせる
    ASSESS: {
      knowledgeTypesA: 3, knowledgeTypesB: 2,
      analysisA: 2, analysisB: 1, analysisWindow: 3,
      judgeNotedA: 0.5, judgeKindsA: 3, judgeKindsB: 2, judgeTradesA: 2,
      diversifyHeldA: 3, diversifyMaxA: 0.4, diversifyHeldB: 2, diversifyMaxB: 0.6,
      riskSafeA: 0.2, riskHotA: 0.3, riskSafeB: 0.1, riskHotB: 0.5,
      reflectRatioA: 0.5, reflectCountA: 2, MEMO_MAX: 200
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { config: api });
})(typeof self !== 'undefined' ? self : this);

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
    TRADES_MAX: 1000,                 // 手で行った取引と積立を合わせた上限
    PRICE_FLOOR: 1,                   // 価格の下限（円）
    // 月ごとの資産増は、各商品の保有上限 × 正の値上がり幅の合計と家計の収入で抑えられる。
    // 先生の商品は 5 × 19,999 × 1,000 万円、実際の通貨は 3 × 1,000 万口 × 10 万円が各月の上限。
    // 架空商品の期間中の最高値の合計が 100 万円以内の市場なら、その分は月 1,000 万口 × 100 万円以内。
    // 60 か月分と開始資金・家計の収入（月 100 万円未満）を足しても約 840 兆円。
    // 架空商品の価格は生成した市場に依存するため、100 万円は価格の制限ではない。
    // 架空商品の価格に理論上の上限はないが、保存上限に届くには 1 億倍以上の値上がりが必要で、実際には起きない。
    MAX_MONEY: 1e15,                 // 保存する金額の上限（円）
    CUSTOM_PRICE_MAX: 10000000,       // 先生の商品の単価上限（円）
    CUSTOM_QTY_MAX: 19999,            // 先生の商品ごとの保有数の上限
    MAX_QTY: 10000000,                // 1 回の数量の上限
    CONCENTRATION_WARN: 0.6,          // 1 商品がこの割合をこえたら知らせる
    MARKETS: ['fiction', 'real', 'replay'],
    REPLAY: [
      { start: '2008-01', label: '世界的な金融危機のころ' },
      { start: '2011-01', label: '東日本大震災のころ' },
      { start: '2012-10', label: '大きな金融緩和と円安のころ' },
      { start: '2020-01', label: '感染症の世界的な流行のころ' },
      { start: '2021-07', label: '急な円安のころ' }
    ],
    MODES: ['invest', 'saving', 'life'],
    LIFE: {
      SALARY: 240000, RAISE_PCT: 3, RAISE_EVERY: 12, TAX_RATE: 0.075, INSURANCE_RATE: 0.145,
      BONUS_EVERY: 6, DEBT_RATE: 0.15, GAIN_TAX_PCT: 20, EMERGENCY_MONTHS: 3, PLAN_MAX: 5, PLAN_QTY_MAX: 1000,
      STYLES: [
        { id: 'low', label: 'つつましく', living: 130000, parts: { rent: 55000, food: 35000, utility: 18000, other: 22000 } },
        { id: 'mid', label: 'ふつう', living: 150000, parts: { rent: 60000, food: 42000, utility: 20000, other: 28000 } },
        { id: 'high', label: 'ゆとり', living: 175000, parts: { rent: 70000, food: 50000, utility: 22000, other: 33000 } }
      ],
      DEFAULT_STYLE: 'mid',
      EVENTS: [
        { id: 'sick', title: '病気で通院した', body: '体調をくずして、しばらく病院に通いました。', p: 0.03, cost: [20000, 60000] },
        { id: 'appliance', title: '冷蔵庫がこわれた', body: '買いかえることにしました。', p: 0.02, cost: [60000, 120000] },
        { id: 'ceremony', title: '友人の結婚式に出た', body: 'お祝いと交通費がかかりました。', p: 0.04, cost: [30000, 50000] },
        { id: 'phone', title: 'スマホを買いかえた', body: '古いスマホが使えなくなりました。', p: 0.02, cost: [60000, 100000] },
        { id: 'move', title: '引っこしをした', body: '仕事の都合で、住む場所が変わりました。', p: 0.008, cost: [150000, 250000] },
        { id: 'gift', title: 'お祝いをもらった', body: '家族から、お祝いのお金をもらいました。', p: 0.02, gain: [30000, 50000] },
        { id: 'jobloss', title: '仕事を失った', body: '会社の業績が悪くなり、仕事を失いました。次の仕事が決まるまでの 3 か月、給付金で収入はふだんの 60% になります。', p: 0.01, incomeFactor: 0.6, months: 3, once: true }
      ]
    },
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

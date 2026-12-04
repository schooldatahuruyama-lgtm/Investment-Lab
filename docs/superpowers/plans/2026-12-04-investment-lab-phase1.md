# Investment Lab（仮称） Phase 1 実装計画

> **For agentic workers:** タスクごとに実装指示書を 1 つ書き、テストを先に書いてから実装する。タスクが終わるごとに `npm test` とブラウザでの確認を行い、コミットする。画面のタスク（Task 5 以降）は、Task 4 のモックアップがユーザーに承認されてから始める。

**Goal:** 架空の市場で 7 種類の金融商品を売買し、理由を記録して結果とくらべられる、1 台の端末だけで動く Web アプリを作る。

**Architecture:** 市場（価格・ニュース・業績）は乱数の種から作る純粋な関数（`market.js`）。売買と評価も純粋な関数（`portfolio.js`）。画面（`app.js`・`chart.js`）はそれを呼んで描くだけ。保存は `localStorage` に「種と自分の行動」だけ。

**Tech Stack:** HTML・CSS・JavaScript だけ（外部ライブラリなし）。テストは `node --test`。Service Worker。GitHub Pages。

**Spec:** `docs/superpowers/specs/2026-12-04-investment-lab-phase1-design.md`（要件は `docs/requirements.md`）

## Global Constraints

- 外部ライブラリ・ネットワークからのパッケージ追加なし。外部への送信なし。フォントは `assets/fonts/` の BIZ UDPゴシック（`css/fonts.css`）だけ。
- 文字は本文 18px、補助 15px 以上。見た目は `docs/mockups/phase1-mockup.html` と `css/app.css` に合わせる。
- モジュールの形: IIFE、`'use strict'`、Node では `module.exports = api`、ブラウザでは `root.InvestLab = Object.assign(root.InvestLab || {}, { <名前>: api })`。
- コメントは日本語で、ファイルの先頭に役割を 1〜2 行。
- 暫定の数値はすべて `js/config.js`（期間と資金の選択肢、ニュースの本数の確率、効果の倍率の幅、逆に動く確率、文章の上限 200 文字、過去の月数 12、価格の下限 1 円）。
- `Math.random()` を計算に使わない（種を作るときだけ）。同じ種なら同じ市場。
- 利用者の書いた文章は `textContent` で出す。`innerHTML` に入れない。
- 画面の文は中学生向けのやさしい日本語。「必ず上がる」「おすすめ」「勝ち・負け」「ランキング」を使わない。
- 計算の結果に NaN・無限大・負の価格・負の現金・負の保有数を出さない。

## Review Focus

1. 同じ種で `generateMarket` を 2 回呼ぶと完全に同じ。種がちがえばちがう。期間 12・36・60 のどれでも配列の長さが合う。
2. ニュースの向きと実際の値動きが、たくさんの種で見ると「同じ向きが多いが、必ずではない」（同じ向きの割合が 55〜85% の間）。
3. 売買のあと、現金 + 保有の評価額が売買の前と同じ（手数料なし）。どんな入力でも現金と保有数が負にならない。
4. 二度押し・読み込み直し・最後の月での操作で、取引が二重にならず、月が期間をこえない。
5. こわれた保存データ・`localStorage` が使えない環境でも、白い画面にならず知らせが出る。
6. 幅 320px〜1366px で、文字が重ならず、ボタンが 44px 以上。
7. 理由の文章に `<script>` などを入れても実行されない。

---

### Task 1: 土台とデータ

**Files:**
- Create: `package.json`, `.gitignore`, `README.md`, `js/config.js`, `js/rng.js`, `js/data.js`
- Test: `tests/rng.test.js`, `tests/data.test.js`

**Interfaces:**
- `rng.create(seed) → { next() → [0,1), normal() → 標準正規, pick(array), int(min, max) }`（mulberry32 など。種は 32 ビットの整数）
- `rng.derive(seed, label) → seed`（商品ごと・月ごとに独立した乱数を作るため）
- `data.PRODUCTS: [{ id, type, name, unit, sector?, business?, risk: 1〜5, desc, start: はじめの価格, mu, sigma, beta }]`（15 商品。設計書 5 章）
- `data.TYPES: [{ id, name, color }]`（7 種類。順番と色は固定）
- `data.NEWS: [{ id, title: [文面…], body: [文面…], effects: { market?, sectors?: {業種: 数}, types?: {種類: 数}, rate? }, target?: 'randomStock' }]`（15 種類以上）
- `data.REASONS`（7 つ）、`data.TUTORIAL`（6 段階）、`data.GLOSSARY`

**Tests:** 乱数が同じ種で同じ列になる／平均と分散がおおよそ合う。商品 id が重複しない、7 種類すべてに商品がある、ニュースの効果が実在する業種・種類だけを指す、文面に「上がる」「下がる」「おすすめ」が入っていない、チュートリアルが 6 段階ある。

**Done:** `npm test` 成功。コミット。

### Task 2: 市場の計算

**Files:**
- Create: `js/market.js`
- Test: `tests/market.test.js`

**Interfaces:**
- `generateMarket(seed, months) → { months, history, prices: { [id]: number[] }, news: Array<Array<{ id, month, title, body, tags }>>, earnings: { [stockId]: Array<{ month, growthPct, label }> }, rates: number[] }`
  - `prices[id]` の長さは `history + months + 1`。`priceAt(market, id, month)` で月 0（開始）を基準に読む（月は −12〜months）。
  - ニュースの効果は公開の結果にふくめない（画面から答えが見えないようにする）。テスト用に `generateMarket(seed, months, { debug: true })` で効果も返す。
- `changePct(market, id, fromMonth, toMonth) → number`
- `newsFor(market, productId, uptoMonth) → 関連ニュース`

**Tests:** Review Focus の 1・2。価格がすべて有限で 1 円以上。定期預金が下がらない。金利引き上げのニュースの次の月に債券が下がる割合が半分より多い。暗号資産のゆれが株より大きい。投資信託のゆれが個別株より小さい。先の月のニュースが `uptoMonth` より先を返さない。

**Done:** `npm test` 成功。100 個の種で 60 か月を作って例外なし。コミット。

### Task 3: 売買・評価・保存

**Files:**
- Create: `js/portfolio.js`, `js/store.js`
- Test: `tests/portfolio.test.js`, `tests/store.test.js`

**Interfaces:**
- `portfolio.newGame({ seed, months, cash }) → state`
  - `state = { v: 1, seed, months, month, startCash, cash, holdings: { [id]: { qty, avgCost } }, trades: [{ no, month, side, productId, qty, price, reasons, note, reflection }], assetHistory: number[], tutorialDone, finished }`
- `portfolio.buy(state, market, { productId, qty, reasons, note, no }) → { ok: true, state } | { ok: false, error: コード }`、`sell` も同じ。エラーのコード: `cash`, `qty`, `holding`, `reason`, `note`, `finished`, `product`, `duplicate`
- `portfolio.advance(state, market) → state`（月を 1 つ進め、総資産を記録。最後の月なら `finished: true`）
- `portfolio.valuation(state, market) → { total, cash, items: [{ productId, qty, avgCost, price, value, pnl, pnlPct }], byType: [{ type, value, share }], returnPct, maxShare }`
- `portfolio.tradeOutcome(state, market, trade) → { thenPrice, nowPrice, changePct }`
- `portfolio.setReflection(state, no, text) → state`
- `portfolio.parseQty(text) → number | null`（全角数字を受ける）
- `store.load() → { state } | { empty: true } | { broken: true }`、`store.save(state) → boolean`、`store.clear()`、`store.validate(obj) → string[]`。保存先を差しかえられるようにする（テスト用）。

**Tests:** Review Focus の 3・4・5。平均の買値、全部売ると保有から消える、理由なしは不可、「その他」は文章が必須、201 文字は不可、同じ `no` は二重に入らない、終了後は売買不可、`validate` が負の現金・知らない商品・月が期間をこえるデータをはじく。

**Done:** `npm test` 成功。コミット。

### Task 4: 画面のモックアップ（ここでユーザーの承認）

**Files:**
- Create: `docs/mockups/phase1-mockup.html`（1 つのファイルで、動かないが見た目は本番と同じ）

ホーム、マーケット一覧、商品の詳細、売買の確認（理由の選択）、ニュース、記録、まなぶ、まとめ、はじめの設定画面を、iPad 横（1180×820）・iPad 縦・スマートフォン（390 幅）で並べる。グラフは Task 2 の実際のデータで描く。
スクリーンショットを撮ってユーザーに見せ、**承認を得てから Task 5 へ**。色（値上がりの色）と文の調子もここで決める。

### Task 5: 画面の土台・ホーム・マーケット・売買

**Files:**
- Create: `index.html`, `css/app.css`, `js/chart.js`, `js/app.js`
- Test: `tests/chart.test.js`（目盛りと座標の計算だけ。DOM なし）

- `chart.scale(values, height) → { min, max, ticks, y(v) }`、`chart.linePath(values, w, h) → string`、`chart.renderLine(el, { values, labels, format })`、`chart.renderStack(el, parts)`。折れ線は当てた月の値を出す。表の表示に切りかえられる。
- はじめの設定 → ホーム → マーケット → 詳細 → 売買の確認 → 確定、「次の月へ進む」まで。
- 確認: Playwright で、はじめる → 買う → 月を進める → 売る → 読み込み直して続きから、を通す。幅 390・820・1180 でスクリーンショットを見る。

### Task 6: ニュース・記録・ふり返り・まなぶ・まとめ

**Files:**
- Modify: `js/app.js`, `css/app.css`

- ニュース一覧、記録（そのあとの値動き・ふり返りの入力）、チュートリアル 6 段階と用語集、最後の月のまとめ、やり直し。
- 確認: 12 か月を最後まで進めてまとめが出る。ふり返りに `<img onerror>` を入れても実行されない。

### Task 7: オフライン・公開の準備

**Files:**
- Create: `sw.js`, `manifest.webmanifest`, `tests/offline.test.js`（キャッシュの一覧と実際のファイルが合うか）
- Modify: `README.md`（使い方、先生向けの説明、確認結果の表）

- 通信を切っても開ける。新しい版に入れかわる。
- リポジトリが用意できていれば push し、GitHub Pages で開いて、買う・進める・売る・オフラインを実際に確かめてから「完了」とする。できなかったことはそのまま報告する。

---

## Phase 2 への申し送り（今回は作らない）

- 保存の形（`state`）は「生徒 1 人分」。授業ルームでは、種・期間・資金・使える商品を先生の設定から受け取り、`state` をサーバーに送るだけで済むようにしてある。
- ニュースの「先生による発生」は、`generateMarket` に「この月にこのニュース」を渡せるようにすれば足りる（Task 2 で引数の場所だけ空けておく）。
- 学習評価の材料（理由の内訳、集中度、ふり返りの有無）は Task 3・6 で計算済みのものを使える。

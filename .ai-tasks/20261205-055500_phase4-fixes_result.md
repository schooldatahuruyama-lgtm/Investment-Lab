# Codex 実装報告

## 変更したファイル

- [js/dataset.js](/home/user/investment-lab/js/dataset.js) — `extra.start` を必須にし、同梱の為替記録と重なる月は保存済みの値を優先するようにしました。CSV の価格は四捨五入し、保存する価格は 1〜1,000 万円の整数に制限しました。
- [js/config.js](/home/user/investment-lab/js/config.js) — 先生の商品の単価上限と、1 商品あたり 19,999 口の数量上限を追加しました。
- [js/portfolio.js](/home/user/investment-lab/js/portfolio.js) — 購入と購入可能数に数量上限を適用し、一部売却時の取得原価を整数で按分するようにしました。
- [js/life.js](/home/user/investment-lab/js/life.js) — 積立にも数量上限を適用し、先生の商品の売却税に既存の整数計算を使うようにしました。
- [js/store.js](/home/user/investment-lab/js/store.js) — 保存時に先生の商品の数量上限と金額の整数性を検証するようにしました。
- [js/teacher.js](/home/user/investment-lab/js/teacher.js) — CSV の価格範囲と、小数を円の整数に丸めることを画面に明記しました。
- [js/app.js](/home/user/investment-lab/js/app.js) — 実際のニュースの分類チップを省き、印と年月を表示するようにしました。
- [docs/setup/rules.json](/home/user/investment-lab/docs/setup/rules.json) — Firebase のルールに `extra.start` と整数価格の制約を反映しました。メモリ版には既存の市場指定の検証経由で反映されます。
- [Phase 4 設計書](/home/user/investment-lab/docs/superpowers/specs/2026-12-05-investment-lab-phase4-design.md) — 3-2 の `extra` の例に `start` を追加しました。
- [tests/dataset.test.js](/home/user/investment-lab/tests/dataset.test.js) — 同梱データを 1・3 か月更新した場合の価格の再現、為替記録のすき間、CSV の価格境界を検証しました。
- [tests/cloud-memory.test.js](/home/user/investment-lab/tests/cloud-memory.test.js) — `extra.start` を含むルームの作成と、開始月の必須性を検証しました。
- [tests/market-real.test.js](/home/user/investment-lab/tests/market-real.test.js) — 両モードで上限まで保有した状態の月送りと保存、積立の上限、利益 5 円に対する売却税 1 円を検証しました。
- [tests/phase4-screens.test.js](/home/user/investment-lab/tests/phase4-screens.test.js) — ニュースの印と分類チップ、CSV の説明文を検証しました。

## テスト結果

`npm test` は 19 ファイル中 18 成功、1 失敗でした。個別テストでは 293 件中 292 件が成功し、失敗は指示書で許容されているサービスワーカーの版ハッシュ検証のみでした。

```text
# Subtest: tests/offline.test.js
not ok 11 - tests/offline.test.js
  ---
  duration_ms: 133.207058
  type: 'test'
  location: '/home/user/investment-lab/tests/offline.test.js:1:1'
  failureType: 'testCodeFailure'
  exitCode: 1
  signal: ~
  error: 'test failed'
  code: 'ERR_TEST_FAILURE'
  ...
```

## 指示書と違う点・判断したこと・残った問題

- 先生の商品の数量上限は、5 商品すべてが最高単価に達しても、合計評価額が 1 兆円の保存上限を下回り、現金などの余地が残るように 19,999 口としました。
- 版ハッシュの更新は Claude Code の `npm run stamp` 実行後に反映されます。
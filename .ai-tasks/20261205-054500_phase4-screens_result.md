# Codex 実装報告

## 変更したファイル

- [js/config.js](/home/user/investment-lab/js/config.js) — 3 種類の市場と、過去再現の 5 つの時期を定義しました。
- [js/app.js](/home/user/investment-lab/js/app.js) — 1 人用の市場選択、追加の為替取得、年月・ニュースの印・商品の出どころ、授業ルームの市場表示を実装しました。
- [js/teacher.js](/home/user/investment-lab/js/teacher.js) — 市場に応じた商品選択と価格 CSV の確認を実装しました。ルーム、生徒の記録、学習評価に市場と年月を表示します。
- [js/data.js](/home/user/investment-lab/js/data.js) — 「実際の記録を使うとき」の教材を追加しました。
- [js/dataset.js](/home/user/investment-lab/js/dataset.js) — 追加取得が成功した場合と、同梱データを使う場合の開始年月の決定を共通化しました。
- [js/format.js](/home/user/investment-lab/js/format.js) — 生徒と先生で使う市場選択、年月の表記、出どころの文言を共通化しました。
- [css/app.css](/home/user/investment-lab/css/app.css) — モックアップの印、注意書き、CSV 入力欄のスタイルを追加しました。
- [tests/phase4-screens.test.js](/home/user/investment-lab/tests/phase4-screens.test.js) — 画面と授業参加のテストを 9 件追加しました。

## テスト結果

`npm test` は 19 ファイル中 18 ファイル成功しました。個別集計は **288 件中 287 件成功、1 件失敗**です。追加した 9 件はすべて成功しました。失敗は `npm run stamp` 前の Service Worker の版チェック 1 件です。

```text
# Subtest: VERSION に事前キャッシュの現在のハッシュが入っている
not ok 1 - VERSION に事前キャッシュの現在のハッシュが入っている
  ---
  duration_ms: 8.881114
  type: 'test'
  location: '/home/user/investment-lab/tests/offline.test.js:13:1'
  failureType: 'testCodeFailure'
  error: |-
    npm run stamp を実行する
    + actual - expected
    
    + '1db34b805a'
    - '97834f7fbe'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: '97834f7fbe'
  actual: '1db34b805a'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/user/investment-lab/tests/offline.test.js:16:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
```

## 指示書と違う点・判断したこと・残った問題

- 現実の市場を開始するとき、画面は `fetchExtra` を 1 回呼びます。追加月がある場合、Phase 4-1 の既存実装は通貨別に最大 3 件の HTTP リクエストを送ります。HTTP リクエスト自体を 1 件にする要件としては未達です。授業ルームの生徒からの為替リクエストは 0 件です。
- 追加取得で先生の価格 CSV に必要な期間が変わったときは、新しい範囲を表示し、CSV の再確認後にルームを作成できるようにしました。
- 既存の学習評価 CSV には説明行がないため、指示書に従い、従来の列構成とファイル名を使っています。
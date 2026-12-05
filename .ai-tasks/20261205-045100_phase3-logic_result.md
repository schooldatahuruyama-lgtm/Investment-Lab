# Codex 実装報告

## 変更したファイル

- [js/config.js](/home/user/investment-lab/js/config.js) にモード、給料・税率、くらし方、人生のできごとの設定を追加しました。
- [js/life.js](/home/user/investment-lab/js/life.js) に月次家計、できごとの抽選、借り入れと返済、積立、終了時の集計を実装しました。
- [js/portfolio.js](/home/user/investment-lab/js/portfolio.js) に家計モードの月進行、売却税、純資産の評価を組み込みました。
- [js/data.js](/home/user/investment-lab/js/data.js) に自動積立の理由と、中学生向けのまなびを4件追加しました。
- [js/store.js](/home/user/investment-lab/js/store.js) に家計、積立の取引、月ごとの純資産の保存時検証を追加しました。
- [js/room.js](/home/user/investment-lab/js/room.js) にルームのモード、開始時のくらし方、記録のモード照合を追加しました。
- [js/session.js](/home/user/investment-lab/js/session.js) でルーム作成時のモードと、新規参加時のくらし方を引き渡すようにしました。
- [js/assess.js](/home/user/investment-lab/js/assess.js) に自動積立と借り入れの評価条件、取引CSVの積立ラベルを追加しました。
- [js/cloud.js](/home/user/investment-lab/js/cloud.js) と [docs/setup/rules.json](/home/user/investment-lab/docs/setup/rules.json) に、作成時のモードと作成後の変更を検証するルールを追加しました。
- [index.html](/home/user/investment-lab/index.html) と [teacher.html](/home/user/investment-lab/teacher.html) に `js/life.js` の読み込みを追加しました。
- [sw.js](/home/user/investment-lab/sw.js) の事前キャッシュに `js/life.js` を追加しました。
- [tests/life.test.js](/home/user/investment-lab/tests/life.test.js) と [tests/rules.test.js](/home/user/investment-lab/tests/rules.test.js) に、投資モードの回帰、7,200か月分の収支、境界条件、ルームのモード制約のテストを追加しました。

## テスト結果

`npm test` は16ファイル中15ファイルが成功しました。個別テスト単位では254件中253件が成功し、失敗は指示書で例外とされた事前キャッシュの版確認1件でした。

```text
not ok 9 - tests/offline.test.js
  ---
  duration_ms: 118.996435
  type: 'test'
  location: '/home/user/investment-lab/tests/offline.test.js:1:1'
  failureType: 'testCodeFailure'
  exitCode: 1
  signal: ~
  error: 'test failed'
  code: 'ERR_TEST_FAILURE'
  ...
```

個別実行で確認した失敗の詳細です。

```text
not ok 119 - VERSION に事前キャッシュの現在のハッシュが入っている
  ---
  duration_ms: 3.011795
  type: 'test'
  location: '/home/user/investment-lab/tests/offline.test.js:13:1'
  failureType: 'testCodeFailure'
  error: |-
    npm run stamp を実行する
    + actual - expected

    + '3d458cc599'
    - '9f953a0dd5'

  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: '9f953a0dd5'
  actual: '3d458cc599'
  operator: 'strictEqual'
```

## 指示書と違う点・判断したこと・残った問題

- 実装前に、種 `314159`、期間12か月、初期資金100万円、モード指定なしで開始し、定期預金を2口購入、1か月進行、1口売却しました。最終状態の `JSON.stringify` を SHA-256 にかけた `988246c084e64022574fb9f10bdf7353c459fe19393733b961d9398b030e4156` を回帰テストに固定し、実装後も一致しました。
- できごとの金額は収入を正、出費を負、失業を0円で記録します。積立の評価額は、売却時点の手動購入分と積立分の数量比で売却数量を按分して計算します。
- 月進行で金額上限を超える場合は元の状態を返し、手動売買は `money` エラーを返します。
- `sw.js` の版更新と公開環境への Firebase ルール反映は未実施です。
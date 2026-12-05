# Codex 実装報告

## 変更したファイル

- [js/room.js](/home/user/investment-lab/js/room.js) に `room.advance` を追加し、ルームで使える商品を積立処理に渡すようにしました。
- [js/session.js](/home/user/investment-lab/js/session.js) で、家計モードの空席に端末の記録なしで参加するとき、席を確保する前にくらし方を検証するようにしました。指定を省略すると `mid` を使い、再参加では保存済みのくらし方を引き継ぎます。
- [js/portfolio.js](/home/user/investment-lab/js/portfolio.js) で、取得代金の按分を丸めずに `BigInt` で売却税を計算し、税額を切り捨てるようにしました。保有分の取得代金の更新は従来どおりです。
- [js/config.js](/home/user/investment-lab/js/config.js) で、売却税率を整数の `GAIN_TAX_PCT: 20` に変更しました。
- [tests/life.test.js](/home/user/investment-lab/tests/life.test.js) で、商品の利用制限、空席への参加と再参加、売却税の端数と上限付近の金額を検証しました。投資モードの保存結果も従来と一致しました。

## テスト結果

`npm test` は16ファイル中15ファイルが成功し、1ファイルが失敗しました。個別テストの出力を確認するため、同じ全テストを `node --test --experimental-test-isolation=none "tests/*.test.js"` で実行した結果、256件中255件が成功し、指示書に記載された版の確認だけが失敗しました。

```text
not ok 121 - VERSION に事前キャッシュの現在のハッシュが入っている
  ---
  duration_ms: 2.942322
  type: 'test'
  location: '/home/user/investment-lab/tests/offline.test.js:13:1'
  failureType: 'testCodeFailure'
  error: |-
    npm run stamp を実行する
    + actual - expected
    
    + '9f953a0dd5'
    - '71b862644d'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: '71b862644d'
  actual: '9f953a0dd5'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/user/investment-lab/tests/offline.test.js:16:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

## 指示書と違う点・判断したこと・残った問題

指示書との差分はありません。画面側から `room.advance` を呼ぶ変更は次の指示書の範囲です。事前キャッシュの版更新は今回の変更範囲外で、ハッシュの不一致が残っています。
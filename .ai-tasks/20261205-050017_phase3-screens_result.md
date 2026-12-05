# Codex 実装報告

## 変更したファイル

- [js/app.js](/home/user/investment-lab/js/app.js) — 生徒画面にモード・くらし方の選択、家計、生活防衛資金、積立、純資産、家計の記録、まとめ、まなびを追加しました。売却確認に税額を表示し、授業の月進行を `room.advance` に統一しました。
- [js/teacher.js](/home/user/investment-lab/js/teacher.js) — ルーム作成時のモード選択と権限エラーの案内、生徒ごとの純資産・くらし方・借り入れ・積立・家計の記録を追加しました。
- [js/session.js](/home/user/investment-lab/js/session.js) — 新規参加時にくらし方の選択を待ってから記録を作ります。不明なくらし方が渡された場合は、端末の記録の有無にかかわらず席を取る前に拒否します。
- [js/life.js](/home/user/investment-lab/js/life.js)・[js/store.js](/home/user/investment-lab/js/store.js) — 月末の現金と借り入れを家計の記録に保存し、表示用の集計と保存時の検証を追加しました。
- [css/app.css](/home/user/investment-lab/css/app.css)・[docs/setup/firebase.md](/home/user/investment-lab/docs/setup/firebase.md) — モックアップの指定スタイルと、Firebase の決まりを更新する手順を追加しました。
- [tests/life.test.js](/home/user/investment-lab/tests/life.test.js)・[tests/phase2c-screens.test.js](/home/user/investment-lab/tests/phase2c-screens.test.js) — 指定された端のケースを検証し、既存の画面テストに `life` の依存を追加しました。

## テスト結果

`npm test` は **16 ファイル中 15 成功、1 失敗**でした。個別テストの内訳は **261 件中 260 成功、1 失敗**で、失敗は事前キャッシュの版確認のみです。

```text
not ok 126 - VERSION に事前キャッシュの現在のハッシュが入っている
  ---
  duration_ms: 2.986023
  type: 'test'
  location: '/home/user/investment-lab/tests/offline.test.js:13:1'
  failureType: 'testCodeFailure'
  error: |-
    npm run stamp を実行する
    + actual - expected
    
    + '71b862644d'
    - 'fa19abdc89'
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 'fa19abdc89'
  actual: '71b862644d'
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/user/investment-lab/tests/offline.test.js:16:10)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
```

## 指示書と違う点・判断したこと・残った問題

- 月末の現金・借り入れが未保存の旧記録では、該当するセルを `—` と表示します。
- `npm run stamp` は指示書どおり Claude Code 側での実行待ちです。
- ブラウザーでのモックアップとの見た目の比較、実機での操作、本番 Firebase での参加・同期は手動未確認です。
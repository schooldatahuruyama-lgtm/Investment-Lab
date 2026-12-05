# Codex 実装報告

Phase 4-1 の現実市場・過去再現を実装しました。架空市場は、種1〜300と3期間を組み合わせた900通りで、変更前の出力と完全に一致しました。

## 変更したファイル

| ファイル | 変更内容 |
|---|---|
| `js/real-data.js` | 指定の為替スナップショットと実際のできごと24件を同梱。 |
| `js/dataset.js` | 年月計算、市場指定の検証、記録の切り出し、CSV解析、追加為替の取得を実装。 |
| `tools/fetch-rates.mjs` | 3通貨の月末値を取得し、同梱データを更新する処理を追加。 |
| `package.json` | `npm run rates` を追加。 |
| `js/data.js` | 実際の通貨3商品と「先生が用意した商品」の種類を追加。 |
| `js/market.js` | 市場別の商品一覧、記録価格、実際のできごとと為替ニュースを実装。 |
| `js/portfolio.js` | 市場指定を保存し、売買と評価でその市場の商品を参照。 |
| `js/life.js` | 積立と売却益の計算を現実の通貨と小数価格の商品に対応。 |
| `js/store.js` | 市場指定と、その市場の商品を使った取引・積立記録を検証。 |
| `js/room.js` | ルームの市場指定、商品制限、生徒の記録との照合を追加。 |
| `js/session.js` | ルーム作成時に市場指定を検証し、ルームの保存と同期に引き継ぐよう変更。 |
| `js/assess.js` | 学習評価とCSVで、その市場の商品名と種類を参照。 |
| `js/cloud.js` | メモリのクラウドで市場指定を検証し、作成後の変更を拒否。 |
| `docs/setup/rules.json` | Firebase に市場指定の形と作成後の変更禁止を追加。 |
| `docs/setup/firebase.md` | Phase 4 の決まりを貼り直す手順を追記。 |
| `js/app.js` | 生徒・1人用の市場生成と商品参照を市場指定に対応。 |
| `js/teacher.js` | 先生画面の商品参照を市場指定に対応。 |
| `index.html`、`teacher.html` | 同梱データとデータ処理のスクリプトを追加。 |
| `docs/mockups/phase1-mockup.html`、`docs/mockups/phase2-mockup.html` | 同じ2つのスクリプトを追加。 |
| `sw.js` | 同じ2つのスクリプトを事前キャッシュに追加。 |
| `tests/dataset.test.js` | 市場指定、CSV、追加為替の応答と5秒の時間切れを検証。 |
| `tests/market-real.test.js` | 架空市場900通り、記録価格、ニュース、売買、保存、人生設計60か月を検証。 |
| `tests/cloud-memory.test.js`、`tests/session.test.js` | 市場指定つきルームの作成、変更拒否、商品制限を検証。 |
| `tests/market.test.js`、`tests/portfolio.test.js`、`tests/rng-data.test.js`、`tests/room.test.js`、`tests/phase2b-screens.test.js` | 既存の架空市場テストで使う商品一覧を更新し、従来の価格・売買の期待値を維持。 |

## テスト結果

`npm test` は18ファイル中17ファイル成功、1ファイル失敗でした。テストケース単位で再実行すると、279件中277件成功、2件失敗でした。

```text
not ok 11 - tests/offline.test.js
  ---
  duration_ms: 130.880993
  type: 'test'
  location: '/home/user/investment-lab/tests/offline.test.js:1:1'
  failureType: 'testCodeFailure'
  exitCode: 1
  signal: ~
  error: 'test failed'
  code: 'ERR_TEST_FAILURE'
  ...
```

```text
not ok 143 - VERSION に事前キャッシュの現在のハッシュが入っている
not ok 152 - フォント一覧は現在の HTML と JavaScript から作った結果と一致する
# tests 279
# pass 277
# fail 2
```

## 指示書と違う点・判断したこと・残った問題

- 指示書にある `sw.js` の版に加え、追加した日本語の文言で必要なフォントが増えたため、生成済みフォント一覧の比較も失敗しています。両方とも Claude Code が担当する `npm run stamp` の生成対象です。
- 為替の取得は模擬応答で、ルームの決まりはメモリのクラウドで検証しました。実際の Frankfurter への取得と Firebase へのルール公開は未実施です。
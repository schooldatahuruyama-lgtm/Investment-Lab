# Codex 実装報告

## 変更したファイル

- [js/chart.js](/home/user/investment-lab/js/chart.js) — `topMargin` を公開し、基準線がある場合の上余白を 24、ない場合を 14 にしました。グラフ全体の高さは維持しています。
- [tests/chart.test.js](/home/user/investment-lab/tests/chart.test.js) — 上余白の切り替えと、基準線の座標が 0〜200 の全整数でラベルが線の 5 px 上に配置されることを確認するテストを追加しました。余白 14 の既存テストも保持しています。
- [sw.js](/home/user/investment-lab/sw.js) — `npm run stamp` で `VERSION` を更新しました。

## テスト結果

- `npm test` — テストファイル 7 件すべて成功、失敗 0 件。
- `node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` — どちらも成功。

## 指示書と違う点・判断したこと・残った問題

`baselineLabelY` の既存式は、`by >= 0` かつ `top >= 20` で `by - 5` を返すため、そのまま使いました。指示書との差異や残った問題はありません。
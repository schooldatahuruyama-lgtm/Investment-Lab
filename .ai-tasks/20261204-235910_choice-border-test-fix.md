# 修正: 選択ボタンの枠のテストが、規則の先頭にある border を見落とす

## 目的
レビュー `.ai-review/20261204-235824_round1.md` の指摘 1（Medium）への対応。

## 変更するファイル
- `tests/offline.test.js` の、`.choice` の枠を調べるテストだけ。
  - `css/app.css` から、セレクタごとに宣言ブロックの中身を取り出す（コメントを除き、`セレクタ { 中身 }` を順に読む。セレクタはカンマで分け、前後の空白を除き、連続する空白は 1 つにそろえる）。
  - セレクタが `.choice span`（子孫。`.choice  span` のように空白が多い形もふくむ）の規則に、`border` で始まる宣言（`border`、`border-width`、`border-top` など。`border-radius` と `border-color` は枠を作らないので除く）が 1 つもないこと。
  - セレクタが `.choice > span`（`.choice>span` もふくむ）の規則に、`border` の宣言があること。宣言がブロックの先頭にあっても、途中にあっても見つかること。
  - 調べる関数はテストファイルの中に置き、その関数自体を小さな CSS の文字列で確かめる: 先頭に border がある `.choice span { border: 1px solid red; }` を違反として見つける／`.choice span { color: red }` は違反にしない／`.choice > span { border: 1px solid #000 }` を正しい規則として見つける／`.a, .choice span { border: 0 }` のようなカンマ区切りも見る。

## 守ること
- `css/`・`js/`・`sw.js` は変えない。ほかのテストは変えない。git の操作はしない。

## 端の場合
- 上の 4 つの小さな CSS。`@media` の中の規則も読めること（中の規則として読む。むずかしければ、`@media` の中は外側と同じに扱う単純な方法でよい。報告に書く）。

## 完了の条件
- `npm test` がすべて成功する。

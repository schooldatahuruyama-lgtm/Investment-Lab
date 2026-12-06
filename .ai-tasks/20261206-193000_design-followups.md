# Stripe 風の見た目: 報告した 4 点を直す

## 目的
ユーザーへの報告（2026-12-06）のあと「直して」と指示があった 4 点。`DESIGN.md` 2 章・5 章の決まりを直し、実装をそろえる。

## 変更内容

### 1. 暗号資産の色（`js/data.js`、`DESIGN.md`、設計書）
- `js/data.js` の `crypto` の `color` を `#6a4ce2` から `#a3268f`（赤むらさき）にする。藍色（`--accent` `#533afd`）のボタン・ナビと見分けるため。ほかの種類の色は変えない。
- `DESIGN.md` 2 章の「暗号資産の色（`#6a4ce2`）は…」の行を、「暗号資産の色は `#a3268f`。藍色のボタンと見分けるため、2026-12-06 に `#6a4ce2` から変えた。」に書きかえる。
- `docs/superpowers/specs/2026-12-04-investment-lab-phase1-design.md` 131 行目あたりの 7 色の並びに `#6a4ce2` が書いてあれば `#a3268f` にする。
- `docs/mockups/` の中に `#6a4ce2` を直接書いているところがあれば同じく直す（`phase1-mockup.html` はさわらない）。

### 2. えらんだ印（`css/app.css`、`docs/mockups/design-stripe.css`）
- `DESIGN.md` 5 章「チェックの印も出す（色だけで示さない）」を `.choice` にも実装する。`.choice input:checked + span` の右上に、チェックの印（`.check input:checked + span::before` と同じ SVG の data URL。地 `--accent`、白い印、18px の丸）を `::after` で出す。文字と重ならないように置く（幅 320px の 3 列でも、ラベルの文字にかぶらない。必要なら、えらんだときだけでなく常に上の余白を足して、えらぶ前後で高さが変わらないようにする）。
- 選べない選択肢（`input:disabled + span`）には印を出さない。
- クラス名は足さない（`js/` は変えない）。`.choice span`（子孫のセレクタ）にふちを書かない決まりは守る。
- モックアップの CSS（`docs/mockups/design-stripe.css`）にも同じ規則を足す。

### 3. 使えないボタン（`css/app.css`、`docs/mockups/design-stripe.css`、`DESIGN.md`）
- `.btn:disabled`（主ボタン・副ボタン・「売る」ボタンのどれも）: 不透明度を使わず、地 `var(--line)`、文字 `var(--sub)`、ふち `var(--line)`、影なし、`cursor: not-allowed` にする（文字と地の比 4.5 以上）。`.stepper button:disabled` など、ほかの使えない押しボタンも同じ考え方にそろえる（丸いボタンは地 `var(--bg)`、ふち `var(--line)`、文字 `var(--sub)`）。
- `DESIGN.md` 5 章の「使えないときは不透明度 .45。」を、上の決まりに書きかえる。
- `tests/design.test.js`: `.btn:disabled` に `opacity` がないこと、`--sub`／`--line` の比が 4.5 以上であることを足す。

### 4. グラフの「開始」の文字が切れる（`js/chart.js`、`tests/` のグラフのテスト）
- 価格の推移のグラフで、「開始」のたての線が右はし（または左はし）に近いと、上の「開始」の文字がグラフの外に出て切れる（今は「開」だけ見える）。文字の位置を、線の左右どちらか入るほうに寄せる（`text-anchor` を `end`／`start` に切りかえる、または x をグラフの内側におさめる）。線がまん中のときは今のまま。
- テスト: `startIndex` が最後の点・最初の点・まん中のとき、文字の x と幅の見つもりがグラフの内側におさまる。

## 守ること
- 上に書いたファイルと `tests/` だけを変える。`js/app.js`・`js/teacher.js` は変えない。
- 文字の大きさ・太さ・グラデーションなしなど、`DESIGN.md` のほかの決まりと `tests/design.test.js` の今のテストを守る。
- `sw.js` の VERSION と `assets/fonts/needed.json` は Claude Code が `npm run stamp` で直す。git の操作をしない。

## 端の場合
| 場合 | 求める見た目 |
|---|---|
| 幅 320px・3 列の選択肢で、えらんだもの | 印が文字にかぶらない。よこにはみ出さない |
| 選べない選択肢 | 印なし。地 `--bg`、文字 `--sub` |
| 使えない主ボタンが白いカードの上／`--bg` の上 | どちらでも文字が読める（比 4.5 以上） |
| 「売る」ボタンが使えない（持っていない商品） | 茶色ではなく、上の使えないボタンの見た目 |
| 暗号資産と外貨（ピンク `#ee7fac`）が内訳の帯でとなりあう | 見分けられる（明るさがちがう） |

## 完了の条件
- `npm test` がすべて成功する（`sw.js` の版・フォント一覧のテストは `npm run stamp` まで失敗してよい）。
- 報告に、変えたファイル・テストの数・指示書とちがう点を書く。

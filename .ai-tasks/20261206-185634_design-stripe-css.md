# 実装指示書: Stripe 風の見た目を css/app.css に反映する

## 目的

要件定義書 8 章（UI/UX 方針）。見た目の規則は `DESIGN.md`（2026-12-06 にユーザーが承認）。
モックアップ `docs/mockups/design-stripe-mockup.html`（Phase 1 の 10 画面）も同じ日に承認済み。
このモックアップの見た目を、本番の画面にそのまま出す。配置・文言・動きは変えない。

## 変更するファイルと内容

### 1. `css/app.css`

`docs/mockups/design-stripe.css` は、今の `css/app.css` の上に重ねる形で書いてある。
この中身を `css/app.css` に**取りこむ**（末尾に足すのではなく、もとの宣言の値を書きかえる。同じセレクタの宣言が 2 か所に残らないようにする）。

- `:root` の変数を `DESIGN.md` 2 章・4 章の値にする。足す変数: `--soft`、`--ink-2`、`--line-input`、`--accent-press`、`--accent-deep`、`--navy`、`--shadow-1`、`--shadow-2`。`--up`、`--down`、`--sell`、`--note-bg`、`--note-line`、`--nav-h` は変えない。
- `design-stripe.css` にある規則は、すべてそのとおりにする。
- 加えて、`design-stripe.css` にない次の部品（Phase 2〜4 と先生用画面）を `DESIGN.md` 5 章に合わせる。
  - 入力欄・選択肢のふちに直接書いてある `#b9c2d0` と `#9aa5b5` は、`var(--line-input)` にする（`.stepper button`、`.wait`、`.check > span::before`、`.level-C`、`.ledger-row.total` の線もふくむ）。グラフの `.chart-base`、`.chart-start`、`.chart-cross` の `#9aa5b5` は変えない。
  - 角の丸み: `.stepper button` は 9999px、`.wait` と `.debt` は 8px、`.level` は 6px、`.bar-track` と `.gauge` は 4px。
  - `.room-strip`: 文字を `var(--accent-deep)` にする。
  - `.code-box`: 地を `var(--navy)`、文字を白にする。`.code-big` の文字も白。`.code-box` の中の `.hint`・`.lead` など `--sub` の色の文字は、白の不透明度 .8 にする（紺の上で読めるように）。`.code-box` が `.card` と同じ要素に付くなら、ふちは `var(--navy)` にする。
  - `.level-B`: 文字を `var(--accent-deep)`。`.level-C`: ふち `var(--line-input)`、文字 `var(--ink-2)`。
  - `.timer`: 色を `var(--ink)` にする（押せないものに藍色を使わない）。
  - `.badge-real` と `.source-note` に直接書いてある `#1f3d8f` を残さない。
  - `.ledger-row .minus`、`.glossary dd`、`.quote` などの `#3d4756`・`#333d4b` は `var(--ink-2)` にする。
  - `.calc`、`.outcome`、`.bar-track`、`.gauge` の地 `#f5f7fb`・`#eef1f6` は、`.calc` と `.outcome` を `var(--soft)`、`.bar-track` と `.gauge` を `#eef1f6` にする。
- 「Phase 3 で css/app.css に足す部品」の段の字下げ（先頭の空白 2 つ）は、この機会にそろえてよい。
- ファイルの先頭のコメントに、見た目の規則は `DESIGN.md` にあることを 1 行で書く。

### 2. `index.html`・`teacher.html`

`<meta name="theme-color">` を `#533afd` にする。ほかは変えない。

### 3. `manifest.webmanifest`

`theme_color` を `#533afd`、`background_color` を `#f6f9fc` にする。

### 4. `assets/icon.svg`

地の色（`fill="#1f3f8f"`）を `#533afd` にする。線は変えない。

### 5. `sw.js`・`assets/fonts/needed.json`

`npm run stamp` で更新する（手で書きかえない）。

## 守ること

- 変えるのは上の 1〜5 と `tests/` だけ。`js/`、`docs/`、`DESIGN.md`、`css/fonts.css` は変えない。
- クラス名を足さない・変えない（`js/app.js` を変えないため）。
- `.choice span`（子孫のセレクタ）にふちの宣言を書かない。ふちは `.choice > span` に書く（`tests/offline.test.js` が調べている）。
- `DESIGN.md` 2 章にない色を足さない。グラデーション、アニメーション、外部のフォント・画像の読みこみを足さない。
- 文字の大きさは 15px より小さくしない。太さは 400 と 700 だけ（今ある 500・600 は、見出し・値段・ボタン・ラベルは 700、表の見出し `.tbl th` は 400 にする）。
- git の状態を変えない。

## 端の場合

| 場合 | 求める見た目 | 確かめ方 |
|---|---|---|
| ボタン・行・選択肢にキーボードでフォーカスした | 3px の `--accent` の輪が、外側に 2px あいて出る | テスト（下の 4）と目で確認 |
| 入力欄にフォーカスした | ふちが `--accent`、輪が出る | 目で確認 |
| 使えないボタン（`:disabled`） | 不透明度 .45。主ボタンでも副ボタンでも読める | 目で確認 |
| 選べない選択肢（`.market-picker .choice input:disabled + span`） | 地 `--bg`、文字 `--sub`。選んだときの藍色にならない | 目で確認 |
| `hidden` の付いた `.field`・ボタン・`.chart-tip` | 出ない（今の `[hidden]` の規則を消さない） | テスト（下の 5） |
| 幅 520px 以下 | カードとシートの余白 16px、総資産の数字 36px。よこにはみ出さない | 目で確認（幅 390px） |
| 幅 900px 以上 | 左のナビの今いる場所が、地 `--accent-soft`・文字 `--accent-deep` | 目で確認 |
| 値下がりの青（`--down`）と藍色がとなりに出る（商品の詳細） | 見分けられる。▲▼ の記号がある | 目で確認 |
| 暗号資産の色（`#6a4ce2`）のグラフ・内訳 | 藍色のボタンとまぎらわしければ、変えずに報告に書く | 目で確認 |

## 追加するテスト（`tests/design.test.js` を新しく作る）

`css/app.css` などを文字列として読んで調べる（今の `tests/offline.test.js` の `read` と同じやり方）。

1. `:root` に `--bg: #f6f9fc`、`--ink: #0d253d`、`--sub: #55647c`、`--line: #e3e8ee`、`--line-input: #7c93b0`、`--accent: #533afd`、`--accent-deep: #4434d4`、`--accent-soft: #eeecff`、`--navy: #1c1e54`、`--up: #c2302b`、`--down: #1c5fc0` がある。
2. `css/app.css`、`index.html`、`teacher.html`、`manifest.webmanifest`、`assets/icon.svg` に、前の色 `#1f3f8f`・`#1f3d8f` が残っていない（大文字・小文字を区別しない）。
3. `.btn` の規則に `border-radius: 9999px` がある。
4. フォーカスの輪の規則（`:focus-visible` をふくむ規則）に `outline: 3px solid var(--accent)` がある。
5. `[hidden]` を消す規則（`.chart-tip[hidden]`、`.field[hidden]`）が残っている。
6. `css/app.css` に `font-weight: 500`、`font-weight: 600`、`font-weight: 300` がない。
7. `css/app.css` の `font-size` のうち px で書いたものに、15px より小さいものがない（グラフの印の `.chart-mark-text` の 13px だけは今のまま残してよい。テストではこの 1 つを除く）。
8. `css/app.css` に `gradient`、`@keyframes`、`animation` がない。`url(` は `data:` で始まるものだけ（チェックの印の SVG。その中の `xmlns='http://www.w3.org/2000/svg'` は外部の読みこみではないので、そのままでよい）。
9. `DESIGN.md` 2 章の文字と地の組について、明るさの比を計算して確かめる: `--ink`／`--card` 4.5 以上、`--sub`／`--bg` 4.5 以上、`--accent`／`--card` 4.5 以上、`--accent-deep`／`--accent-soft` 4.5 以上、白／`--navy` 4.5 以上、`--line-input`／`--card` 3 以上。値は `css/app.css` の `:root` から読む。

今あるテストは変えない（`tests/offline.test.js` の `.choice` のふちのテストは、そのまま成功すること）。

## 完了の条件

- `npm run stamp` のあと、`npm test` がすべて成功。
- `node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` が成功。
- 報告に、変更したファイル、テストの結果、指示書と違う点、「端の場合」の表で変えずに報告することになっている点を書く。

## 実装のあとに Claude Code が確かめること（Codex は行わない）

- `index.html` と `teacher.html` を、幅 390px・820px・1180px で開き、Phase 1〜4 と先生用の画面を見る。`docs/mockups/design-stripe-mockup.html` の 10 画面と見くらべ、同じ見た目であること。
- 先生用画面と Phase 2〜4 の画面（ルーム、人生設計、現実市場）はモックアップがない。画面の写真をユーザーに見せて、承認を得てから公開する。

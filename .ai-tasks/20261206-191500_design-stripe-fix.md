# Stripe 風の見た目のレビュー修正（round 1）

## 目的
`.ai-review/20261206-100911_round1.md` の指摘 1。えらんだ選択肢の色を、承認済みのモックアップ（`docs/mockups/design-stripe.css` 75 行目）にそろえる。

## 変更内容（`css/app.css` と `tests/design.test.js` だけ）
- `.choice input:checked + span` と `.check input:checked + span`: `border-color: var(--accent)`、`background: var(--accent-soft)`、`color: var(--accent-deep)` にする（今は、ふちと文字の色が逆）。`.reason:has(input:checked)` も同じ 3 つの値になっているか確かめ、ちがえば直す。
- `tests/design.test.js` に、上の 3 つの規則が `border-color: var(--accent)` と `color: var(--accent-deep)` を持つことを確かめるテストを 1 つ足す。

## 守ること
- ほかの規則・ファイルは変えない。クラス名を足さない。`sw.js` の VERSION は Claude Code が `npm run stamp` で直す。git の操作をしない。

## 端の場合
- 選べない選択肢（`.market-picker .choice input:disabled + span`）は今のまま（地 `--bg`、文字 `--sub`）。えらんだときの色にならないこと。

## 完了の条件
- `npm test` がすべて成功する（`sw.js` の版のテストは `npm run stamp` まで失敗してよい）。

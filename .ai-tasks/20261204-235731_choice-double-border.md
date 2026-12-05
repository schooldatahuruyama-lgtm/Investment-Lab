# 修正: 先生の画面の選択ボタンで、枠が二重に出る

## 目的
`teacher.html`「新しいルームを作る」の選択ボタン（期間・はじめの資金・記録を残す期間）で、外の枠の中にもう 1 つ枠が出ている（ユーザーの報告）。承認済みのモックアップ（`docs/mockups/phase2-mockup.html`）どおり、枠は 1 つにする。

## 原因
`js/teacher.js` の `choices()` は `label.choice > input + span > span（文字）+ small` を作る。`css/app.css` の `.choice span { border… }` が、内側の span にも当たっている。

## 変更するファイル
- `css/app.css`: `.choice span { … }` のセレクタを `.choice > span { … }` に変える（中身は変えない）。`.choice input:checked + span` などほかの行は変えない。
- `tests/` に、この崩れを防ぐテストを 1 つ加える（既存の CSS を読むテストがあればそこへ。なければ既存のテストの書き方に合わせて新しいファイル）: `css/app.css` に、枠（border）を付ける `.choice span`（子孫セレクタ）の規則がなく、`.choice > span` の規則があること。

## 守ること
- `js/teacher.js`・`js/app.js` は変えない。見た目のほかの部分は変えない。
- `sw.js` などの版の更新は Claude Code が `npm run stamp` で行うので、手で変えない。git の操作はしない。

## 端の場合
- 生徒の画面（`js/app.js` の `choice()`。span の中は文字と small だけ）の見た目が変わらないこと: `.choice > span` は今までどおり当たる。
- 小さい文字（small）のある・なしの両方で、枠が 1 つ。

## 完了の条件
- `npm test` がすべて成功する（版の確認のテストが落ちる場合は、その旨を報告に書く。Claude Code が stamp を行う）。

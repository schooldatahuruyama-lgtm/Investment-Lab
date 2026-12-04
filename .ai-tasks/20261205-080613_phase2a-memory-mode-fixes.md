# 実装指示書: memoryOnly の入り方と、知らせの文

`.ai-review/20261204-230514_round1.md` の指摘 1 と 2。

## 1. 完了の処理で `memoryOnly` に入るとき（`js/session.js`）

- 送信の完了の処理で、保存場所の記録（`stored`。別のタブが書いた、より新しい記録のことがある）の `pending`・`syncedAt` を書きもどそうとして失敗したら、`memoryOnly` に入り、**書こうとした記録（`stored` の state と、書こうとした `pending`・`syncedAt`）を自分の中の記録にする**。送った古い記録を残さない。
- すでに `memoryOnly` の間は、その間に `save` された自分の中の記録を保つ（完了の処理で古いものにもどさない）。
- テスト: タブ A（`syncA`）が取引 1 を保存して送信を止めておく → タブ B（`syncB`、同じ storage）が読み直して取引 2 を足して保存 → storage の `setItem` を例外にする → A の送信を通す → A は `memoryOnly`、`syncA.latest()` は取引 1 と 2 のある state → A がその上で取引 3 を `save` → サーバーの記録に 1・2・3 がある。

## 2. 知らせ（`js/app.js`）

`sync.memoryOnly()` が真の間:
- 「通信できません。記録はこの端末に保存しています。つながったら送ります。」と「記録が大きくなり…記録はこの端末に残っています。…」は出さない。
- 送信の状態が `pending` なら、代わりに「通信できず、この端末にも保存できません。この画面を閉じると、送っていない記録が消えます。つながるまで、この画面を開いたままにしてください。」を出す。
- `toobig` なら「記録が大きくなり、先生に送れなくなりました。この端末にも保存できません。先生に伝えてください。」を出す。
- 今ある「保存できません」の知らせ（端末に保存できないとき）は、そのまま出す。
- どの知らせを出すかを決める部分を純粋な関数にして `_test` に出し（`syncNotice({ status, memoryOnly })` → 文か null）、6 通り（`sent / pending / toobig` × `memoryOnly` の真偽）と `lost` をテストする。

## 守ること

変えるのは `js/session.js`・`js/app.js`・`tests/` と、`npm run stamp` が変える `sw.js`・`assets/fonts/needed.json`。上に書いた文以外は変えない。git の状態を変えない。

## 完了の条件

`npm run stamp` のあと、`npm test` がすべて成功。`node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` が成功。報告に、変更したファイル・テストの結果・指示書と違う点を書く。

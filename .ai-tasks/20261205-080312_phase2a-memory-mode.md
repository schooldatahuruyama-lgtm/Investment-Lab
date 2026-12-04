# 実装指示書: 端末に書けないときは、画面の記録だけを正とする

`.ai-review/20261204-230205_round2.md` の指摘 1 と 2。場面ごとの退避（「失敗した時点の保存場所の中身とくらべる」）は順序の組み合わせが多く、取りこぼしが残る。次の単純な決まりに置きかえる。

## 決まり（`js/session.js`）

`sync` は「端末を使わない」状態（`memoryOnly`）を持つ。

- **入る**: 端末の保存場所への書きこみが失敗したとき（`save` の中でも、送信の完了の処理の中でも、`join`・`resume` の中でも）。
- **その間**:
  - `sync` は、最後に `save` された（または参加のときに採った）state・`pending`・`syncedAt` を自分の中に持ち、それだけを正とする。
  - `latest(current)` は、その state を返す（保存場所は読まない）。
  - 送信は、その state を送る。成功したら、自分の中の `pending` と `syncedAt` を更新する。
  - `save` のたびに、保存場所への書きこみをもう一度ためす（`{ meta, state, pending, syncedAt }` の今の値で）。
- **出る**: 書きこみが成功したとき。そこからは今までどおり（保存場所が正）。
- `join`・`resume` は、採った記録を保存場所に書けなかったら、戻り値に `localFailed: true` を入れる。`createSync` は `initial: { state, pending, syncedAt }` と `memoryOnly: true` を受け取れるようにし、`app.js` は `localFailed` のときそれを渡す。
- `sync.memoryOnly()` → 真偽 を公開する。
- 今ある「失敗した時点の保存場所の中身とくらべる」退避の処理（`unsaved`・`previous`・`fallback` など）は消し、上の決まりに置きかえる。

## 画面（`js/app.js`）

- `sync.memoryOnly()` が真の間、`storage` イベントでの入れかえをしない（知らせの帯の更新だけ）。操作の前の読み直しは `sync.latest(game)`（今のまま）。
- 「保存できません」の知らせは今のものを使う（文は変えない）。

## テスト（`tests/session.test.js`）

指摘の 2 つの場面を、そのまま書く。

1. 取引 A の端末への保存は成功、A の送信を止めておく → 取引 B の端末への保存だけ失敗させる（`setItem` を途中から例外にする）→ A の送信を通す → B の送信も終わる → サーバーの記録に A と B がある。`latest` は A と B のある state。そのあとの取引 C（書きこみは失敗のまま）のあと、サーバーに A・B・C。
2. 端末に書けない storage で `join`（サーバーに記録あり）→ `localFailed: true` → `createSync` に `initial` と `memoryOnly` を渡す → 売買して `save` → サーバーの記録に、参加の前からあった取引と新しい取引の両方がある。
3. `memoryOnly` の間に書けるようになる → 次の `save` で保存場所に最新の state が入り、`memoryOnly()` が偽になる。そのあと別の `sync`（別のタブ）が書いた記録を `latest` が返す。
4. `memoryOnly` の間は、保存場所に別の（古い）記録があっても `latest` と送信がそれを使わない。
5. 今あるテスト（通信なしの `pending`、出入りの順、番号ごとの保存、`toobig`、`lost`、2 つのタブ）がそのまま成功する。前の修正で足した「書きこみだけ失敗する storage」のテストは、新しい決まりの形に直す。

## 守ること

変えるのは `js/session.js`・`js/app.js`・`tests/session.test.js` と、`npm run stamp` が変える `sw.js`・`assets/fonts/needed.json`。画面の文は変えない。git の状態を変えない。

## 完了の条件

`npm run stamp` のあと、`npm test` がすべて成功。`node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` が成功。報告に、変更したファイル・テストの結果・指示書と違う点を書く。

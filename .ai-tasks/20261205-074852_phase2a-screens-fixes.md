# 実装指示書: Phase 2a-2 のレビュー指摘の修正

`.ai-review/20261204-224711_round1.md` の指摘 1〜5 と、Claude Code が見つけた 1 点。まだ公開前なので、端末の保存の形の移行は考えなくてよい。

## 1. 同じ端末の別のタブ（`js/app.js`）

- 参加中、`window` の `storage` イベントで、自分のルーム・番号の保存場所（下の 4 の新しいキー）が書きかわったら、その記録を読み直して `game` に入れかえ、市場はそのままで画面を描き直す（開いている売買のダイアログは閉じ、「ほかのタブで記録が変わりました。新しい記録を表示します。」と知らせる）。読んだものがこわれていたら入れかえない。
- 参加中の印（`investlab.room.current.v1`）が別のタブで消された・別のルームや番号に変わったら、このタブは売買と月の進行を止め、「ほかのタブで授業から出ました。読み込み直してください。」と知らせる。
- 判断の部分は純粋な関数にして `_test` に出す: `storageAction({ key, newValue }, { room, no })` → `'reload' | 'left' | 'ignore'`。テストする（ほかのルームのキー・ほかの番号のキー・1 人の記録のキー `investlab.v1` は `ignore`）。

## 2. 送信の順（`js/session.js`）

- 同じ `cloud`・ルーム・番号の `createSync` は、同じ送信の列を使う（モジュールの中に、`cloud` ごと・`room/no` ごとの列を持つ。`WeakMap` など）。出て入り直しても、前の送信が終わってから次が送られ、**最後に `save` された state がサーバーに残る**。
- テスト: 1 つ目の `sync` の送信をおくらせたまま `leave` → 同じ番号に `join` → 新しい `sync` で `save` → おくらせた送信を通す → サーバーに残るのは新しい `sync` の state。

## 3. どちらの記録を使うか（`js/session.js`・`js/room.js`）

- 端末の記録の形を `{ meta, state, pending, syncedAt }` にする。`syncedAt` は、端末の記録がサーバーと合っていたときの、サーバーの `updatedAt`（まだ 1 回も合っていなければ `null`）。送信が成功したら、その送信の `updatedAt` を入れる。サーバーの記録を採ったときは、その `updatedAt` を入れる。
- `join`・`resume` の選び方（`room.choose(local, remote)` → `'local' | 'remote'` として公開。`local` は `{ state, pending, syncedAt }` か null、`remote` は `{ state, updatedAt }` か null）:
  1. 片方しかなければ、あるほう。
  2. 端末に送っていない変更がない（`pending` が偽）→ サーバー。
  3. `pending` が真で、サーバーの `updatedAt` が `syncedAt` と同じ（サーバーはその間に変わっていない）→ 端末。
  4. `pending` が真で、サーバーも変わっている → `room.newer`。ただし、月・取引の数・ふり返りの数がすべて同じなら**サーバー**。
- `room.newer` の「すべて同じなら local」は、`choose` の 4 では使わない（`newer` に、同じときの答えを引数で渡せるようにするか、`choose` の中で先に同じかどうかを見る）。
- テスト: 指摘の場面（端末 A がふり返りを書いて送る → 席を空ける → 端末 B が書き直して送る → 席を空ける → A が入り直す → B の文が残る）。`choose` の 4 つの枝と、同じときにサーバーになること。A が通信なしで書いた（`pending`）あと、サーバーが変わっていなければ A の変更が送られること。

## 4. 端末の保存場所を番号ごとに（`js/room.js`・`js/session.js`・`js/app.js`）

- `room.storeKey(room, no)` → `'investlab.room.' + room + '.' + no + '.v1'`。記録の中の `no` は要らなくなるので消してよい。
- テスト: 番号 A で通信なしの売買（`pending`）→ 出る → 同じ端末で同じルームの番号 B に参加して売買 → 出る → A に入り直す → A の送っていなかった売買が残っていて、送られる。B の記録は A にまざらない。

## 5. 大きすぎる記録（`js/session.js`・`js/app.js`）

- `save`・`flush` は、送る前に `JSON.stringify(state).length` を見て、`room.STATE_MAX`（200000。`rules.json` と同じ数。`room.js` に足す）をこえていたら通信せず、`status: 'toobig'` を返す。端末の保存は今までどおり行い、`pending` のまま。
- `permission` で断られたときは、席を読み直して、自分の席でなくなっていれば `lost`、自分の席のままなら `pending`（ほかの理由。次の `flush` でもう一度）。
- 画面: `toobig` のとき、知らせの帯に「記録が大きくなり、先生に送れなくなりました。記録はこの端末に残っています。先生に伝えてください。」を出す。売買は止めない。
- テスト: 上限ちょうどは送る、1 文字こえると `toobig` で通信が起きない。席があるのに断られた場合は `pending`、席がなくなっていれば `lost`。`tests/rules.test.js` に、`room.STATE_MAX` が `rules.json` の数と同じことのテスト。

## 6. 「ルームを消す」の文（`js/teacher.js`）

- カードの中、ボタンの上に `.hint` で「保存は yyyy年m月d日まで。消すと、このルームの生徒の記録はすべて消え、もとにもどせません。」を出す（日付は `meta.expiresAt` を日本時間で）。ボタンは `btn btn-sell`（モックアップと同じ）。

## 守ること

- 変えてよいファイル: `js/app.js`・`js/session.js`・`js/room.js`・`js/teacher.js`・`tests/`・`sw.js` と `assets/fonts/needed.json`（`npm run stamp` が変える分だけ）。`js/cloud.js`・`docs/`・計算のファイルは変えない。
- 画面の文は、上に書いたもの以外は変えない。git の状態を変えない。パッケージを足さない。

## 完了の条件

`npm run stamp` のあと、`npm test` がすべて成功。`node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` が成功。報告に、変更したファイル・テストの結果・指示書と違う点を書く。

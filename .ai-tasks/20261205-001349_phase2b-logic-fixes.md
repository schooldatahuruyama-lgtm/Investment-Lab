# Phase 2b-1 の修正（レビュー round 1 の指摘 1〜3 と、追加の 1 件）

## 目的
`.ai-review/20261205-001228_round1.md` の指摘への対応。もとの指示書は `.ai-tasks/20261205-000811_phase2b-logic.md`。

## 変更内容

### A. `js/cloud.js` — 条件つきの書きこみ `change(path, fn)`
本物（`createFirebase`）と練習用（`createMemory`）の両方に足す。
- `client.change(path, fn)` → Promise。`path` の今の値を読み、`fn(今の値)` の返す値を書く。**読んでから書くまでの間にほかの書きこみがあったら、書かずに読み直して `fn` からやり直す**（最大 5 回。こえたら `code: 'network'`）。`fn` が例外を投げたら、書かずにその例外で失敗する。`fn` が `undefined` を返したら、書かずに今の値を返す。成功したら書いた値を返す。
- 本物: 読むときはヘッダー `X-Firebase-ETag: true` を付けて GET し、応答の `ETag` ヘッダーを取る。書くときは PUT にヘッダー `if-match: <ETag>` を付ける。応答が 412 のときが「ほかの書きこみがあった」（412 の応答の `ETag` と本文を、次の `fn` の入力に使ってよい）。401/403 は `permission`、通信の失敗は `network`（ほかの書きこみと同じ分け方）。`ETag` が取れないときは `network`。認証の付け方・トークンの更新は、ほかの読み書きと同じ。
- 練習用: 読んだ値（JSON の文字）と、書く直前の値をくらべ、ちがえばやり直す。決まり（だれが書けるか・形）は `set` と同じに確かめる。
- `change` に `null` を書かせること（消すこと）は受け付けない（`fn` が `null` を返したら `invalid`）。

### B. `js/session.js`
- `forceNews(cloud, room, month, newsId)`: `cloud.change(paths.meta(room), fn)` で書く。`fn(meta)` の中で、`meta` がない → `code`／owner がちがう → `permission`／`validateMeta` に通らない → `invalid`／`meta.month !== month` → `stale`／`room.addForced` が ok でない → `invalid`（`reason` 付き）を投げ、ok なら `forced` を入れた新しい `meta` 全体を返す。**やり直しのたびに、最新の `meta` で重複・上限・月を判定し直す。**
- `advanceTo(cloud, room, month)`: 同じく `change` で書く。`fn(meta)` で、`month` が整数でない・`meta.months` より大きい → `invalid`、`month <= meta.month` → `undefined`（書かずに今の `meta` を返す）、それ以外は `month` を入れた新しい `meta`。2 つのタブが別々の月を目ざしても、`permission` にならず、進んだあとの `meta` が返る。
- `createRoom` の `options.products`: **商品の id の配列**を受け取る。`undefined` → `meta.products` を書かない（全部）。配列でない・空の配列・知らない id が 1 つでもある → `invalid`。同じ id の重複は 1 つにまとめる。すべての商品が入っている配列は、`meta.products` を書かない（全部と同じ）。保存の形は `{ id: true }`。今のテストで object を渡している所は配列に直す。

### C. `js/market.js`・`js/room.js` — Firebase が配列で返す `forced`
Firebase は、キーが 0 から続く object を配列（すき間は `null`）で返すことがある。例: `forced = { '0': ['a'], '2': ['b'] }` を書くと `[['a'], null, ['b']]` が返ることがある。
- `market.normalizeForced`: `forced` が**配列**のとき、添字を月として読む（`null`・`undefined` の要素はとばす）。月ごとの値も、配列（`null` の要素はとばす）と 0 始まりの object の両方を受け付ける（今のまま）。文字・数・真偽は今までどおり捨てる。
- `room.validateMeta`: 同じ形（配列で `null` のすき間あり）を正しいものとして通す。`null` でない要素の形は今までどおり確かめる。
- `room.addForced` が返す `forced` は、いつも `{ 月: [id] }` の object（配列で来たものも直す）。
- もとの指示書の「`forced` が `[]` のとき、市場は今と同じ」はそのまま成り立つ（空の配列 = ニュースなし）。「配列は捨てる」という今のテストは、この仕様に直す。

## 守ること
- 変えるのは `js/cloud.js`・`js/session.js`・`js/market.js`・`js/room.js` と、それらのテストだけ。`js/app.js`・`js/teacher.js`・`css/`・HTML・`sw.js`・`docs/setup/rules.json` は変えない。
- 先生のニュースがないときの市場のハッシュのテストは、値を変えない。
- git の操作はしない。秘密の値を書かない。

## 端の場合とテスト
- `tests/cloud-firebase.test.js`（にせの fetch）: `change` が GET に `X-Firebase-ETag: true`、PUT に `if-match` を付ける／412 → 読み直して `fn` をやり直し、2 回目で成功／412 が 5 回続く → `network`／`fn` が例外 → PUT しない／`fn` が `undefined` → PUT しない／403 → `permission`／`ETag` なし → `network`／設定が空 → `config`。
- `tests/cloud-memory.test.js`: `change` の成功／`fn` の実行中に別の書きこみが入る（`fn` の中から同じ cloud の `set` を呼ぶなどで再現）→ やり直して最新の値で書く／決まりに反する値 → `permission`／`null` → `invalid`。
- `tests/session.test.js`: 2 つの先生の画面が、同じ `meta` を読んだあとで別々のニュースを足す → 両方が残る（2 件）／同じニュースを足す → 2 つ目は `duplicate`／片方が月を進め、もう片方が古い月にニュースを足す → `stale` で、過ぎた月の `forced` は変わらない／3 件ある月に 2 つが同時に足す → 片方は `full`／`advanceTo`: A が 1 を目ざす間に B が 2 まで進める → A は失敗せず、月 2 の `meta` が返る／`createRoom` の `products`: 配列で成功・空の配列・知らない id・配列でない値・重複・全部入り。
  - 「同じ `meta` を読んだあと」は、練習用の cloud の `get`／`change` をテストの中で包み、決めた順番で進めて再現する（時間に頼らない）。
- `tests/market.test.js`・`tests/room.test.js`: `[['a'], null, ['b']]` の形が `{ '0': ['a'], '2': ['b'] }` と同じ市場になる／`validateMeta` が通す／`addForced` の返す形が object。

## 完了の条件
- `npm test` が、版の確認のテスト（Claude Code が `npm run stamp` を行う）を除いてすべて成功する。

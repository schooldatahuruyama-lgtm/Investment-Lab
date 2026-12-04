# 実装指示書: Phase 2a-1 のレビュー指摘の修正

`.ai-review/20261204-212952_round1.md` の指摘 1〜6。`docs/setup/rules.json` は Claude Code がすでに直した（読むだけ。変えない）。

## 1. ログアウト・切りかえで監視を止める（`js/cloud.js` の `createFirebase`）

- `watch` は、始めたときの利用者（uid）にひもづける。`signOut`・`signInAnonymously`・`signInTeacher` で利用者が変わったら、開いている `EventSource`・つなぎ直しのタイマー・定期の取得をすべて止め、それぞれの `onError` を `auth` で 1 回呼ぶ。
- 止めたあとにおくれて届いた `get` の結果・イベントは捨てる（`onValue` を呼ばない）。
- `createMemory` も同じ（利用者が変わったら、その層の監視を止めて `onError(auth)`）。
- テスト: 先生で `watch` → `signOut` → にせの `EventSource` が閉じている、タイマーが残っていない、そのあとイベントを流しても `onValue` が呼ばれない、`onError` が `auth` で 1 回。取得の途中で `signOut` した場合も `onValue` が呼ばれない。

## 2. 断られたトークンを引きつぐ

- `auth_revoked` が 3 回目の失敗で、定期の取得に切りかわるときも、はじめの取得の前にトークンを更新する（断られたトークンをそのまま使わない）。
- テスト: 3 回続けて `auth_revoked` → 定期の取得のはじめの通信の前に、更新の通信が 1 回ある。

## 3. 決まりとコードをそろえる（`js/room.js`・`js/cloud.js` の練習用の決まり）

`rules.json` の今の形に合わせる。
- `meta.products` は **`{ 商品の id: true }`** の形（配列ではない）。`room.validateMeta` は、キーが実在する商品 id で値が `true` であることを見る。`products` がない・空なら「すべての商品」。`room.productIds(meta)` → 使える商品 id の配列（`data.PRODUCTS` の順）を足す。
- `seed`・`month`・`createdAt`・`expiresAt` は 0 以上の整数。`name` は前後に空白がなく、1〜30 文字（`newMeta` は前後の空白を取ってから入れる。`validateMeta` は、前後に空白があるものを落とす）。
- 練習用の決まりも同じ判断にする。
- `tests/rules.test.js`: `rules.json` の商品の正規表現が、`data.PRODUCTS` のすべての id に合い、知らない id（`x_unknown`・空）に合わない。`seed`・`month` の決まりに `% 1 === 0` がある。
- 同じ入力（小数の種、小数の月、空白だけの名前、前に空白のある名前、知らない商品、`products: ['s_mirai']` の配列）を練習用が断ることのテスト。

## 4. 親への書きこみ

- 練習用: `teacherRooms/{uid}` に、子を持たない値（`true`・文字・数）を書けない。`{ room: true }` の形は書ける。消す（null）のは本人ならよい。
- 練習用: 持ち主が `rooms/{room}/meta` を消すとき、消したあとにそのルームに何も残らないなら通す（Firebase と同じ）。`seats` などが残るなら断る。
- それぞれテスト。

## 5. 練習用のログインはタブごと

- `createMemory({ storage, authStorage, ... })`: ログイン中の利用者は `authStorage`（ブラウザでは `sessionStorage` を渡す）に置く。`authStorage` がなければ、その層の中の変数に持つ（`storage` には置かない）。データは今までどおり `storage` で共有。
- 匿名の uid は、暗号の乱数（`room.secureRandom`。テストでは `random` を渡せる）から作る。
- テスト: 同じ `storage` で、`authStorage` が別の 2 つの層が、別の uid になる。1 つ目が席を取ったあとに 2 つ目を作っても、2 つ目は同じ席を取れない・記録を読めない。同じ `authStorage` で作り直すと、同じ uid にもどる。

## 6. `events`

- `addEventListener` と `removeEventListener` の両方があるときだけ使う。最後の監視を止めたら、登録を外す。テスト。

## 守ること

- 変えるのは `js/room.js`・`js/cloud.js` と、その 4 つのテスト。`docs/setup/rules.json`・`index.html`・`js/app.js`・`sw.js`・ほかは変えない。
- git の状態を変えない。パッケージを足さない。`Math.random()` を使わない。

## 完了の条件

`npm test` がすべて成功。報告に、変更したファイル・テストの結果・指示書と違う点を書く。

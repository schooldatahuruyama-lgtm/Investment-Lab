# 実装指示書: 先生のログインの順と、`forced` の決まりのテスト

`.ai-review/20261204-222407_round1.md` の指摘 1 と 2。

## 1. 先生のログイン（`js/cloud.js` の `createFirebase`）

- `signInTeacher` は、パスワードの認証で受け取ったトークンを**まだ保存せずに**使って `teachers/<uid>` を読む。読めてから（`true` かどうかがわかってから）、このログインの要求がいちばん新しいことを確かめ、ログインを保存して利用者を切りかえる。
- `teachers/<uid>` の読みこみが失敗した（`network` など）ときは、`signInTeacher` はその `code` で失敗し、**前の利用者・保存されたログイン・監視はそのまま**。
- `teachers/<uid>` が `true` でないときは、今までどおり `{ uid, teacher: false }` で入る（保存される `teacher` は `false`）。
- テスト: 匿名で `watch` している間に `signInTeacher` → 認証は通るが `teachers` の読みこみが通信エラー → `signInTeacher` が `network` で失敗、`currentUser()` は前の匿名の利用者、保存されたログインも前のまま、監視は続いていて次のイベントで `onValue` が呼ばれる。そのあと同じ先生でもう一度ログインして成功 → `teacher: true`。

## 2. `forced` の形（テストだけ）

- `docs/setup/rules.json` は Claude Code が直した（`forced` と `forced/$month` に `newData.hasChildren()`）。変えない。
- `tests/rules.test.js`: `forced` と `forced/$month` に `.validate` があること。
- `tests/cloud-memory.test.js`: `forced: true`・`forced: { 1: 'event' }` を練習用が断り、`forced` なし・`forced: { 1: ['rate_up'] }` は通ること（すでにあれば足さない）。

## 守ること

変えるのは `js/cloud.js` と上のテスト。ほかは変えない。git の状態を変えない。

## 完了の条件

`npm test` がすべて成功。報告に、変更したファイル・テストの結果・指示書と違う点を書く。

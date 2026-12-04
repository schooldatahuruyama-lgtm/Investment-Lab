# Codex 実装報告

## 変更したファイル

- [index.html](/home/user/investment-lab/index.html) に授業ルーム用のスクリプトを追加しました。
- [js/app.js](/home/user/investment-lab/js/app.js) に参加フォーム、授業の再開・退出、通信状態の表示、席を空けられた場合の操作停止を実装しました。
- [js/session.js](/home/user/investment-lab/js/session.js) に席の確保、記録の比較・再送、ルームの作成・一覧・監視・削除を実装しました。
- [teacher.html](/home/user/investment-lab/teacher.html) に先生用の入口を追加しました。
- [js/teacher.js](/home/user/investment-lab/js/teacher.js) にログイン、ルームの一覧・作成、参加状況、個別記録、席の解除を実装しました。
- [css/app.css](/home/user/investment-lab/css/app.css) にモックアップの授業ルーム用スタイルを追加しました。
- [sw.js](/home/user/investment-lab/sw.js) に新規ファイルの事前キャッシュと、先生用ページのオフライン配信を追加しました。
- [tests/session.test.js](/home/user/investment-lab/tests/session.test.js) に参加・再開・同期・席の引き継ぎ・保存期限のテストを追加しました。
- [tests/app-flow.test.js](/home/user/investment-lab/tests/app-flow.test.js) に入力の正規化とエラー文のテストを追加しました。
- [tests/offline.test.js](/home/user/investment-lab/tests/offline.test.js) に事前キャッシュと先生用ページの配信テストを追加しました。

## テスト結果

- `npm test` は12ファイルすべて成功しました。テストケース単位でも142件すべて成功しました。
- `npm run stamp`、`node tools/release-stamp.mjs --check`、`node tools/font-list.mjs --check`、`git diff --check` はすべて成功しました。フォント一覧は再生成後も同じ内容でした。
- 模擬 DOM と練習用データで、先生のログインとルーム作成から、生徒の参加・月の進行・個別記録の表示・席の解除・退出まで確認しました。

## 指示書と違う点・判断したこと・残った問題

- 同じ端末で出席番号を切り替えたときに別の番号の記録を引き継がないよう、端末の授業記録に `no` を追加しました。先生のログイン情報には専用の保存キーを使い、生徒のログイン情報と分けました。
- 実ブラウザーでの見た目、Service Worker の実機動作、実際の Firebase への接続は未確認です。
# Codex 実装報告

## 変更したファイル

- [tools/font-list.mjs](/home/user/investment-lab/tools/font-list.mjs) — HTML・JavaScript の文字と CSS の `unicode-range` から必要なフォントを選び、一覧を生成します。`--check` で生成済みの一覧との一致を確認できます。
- [assets/fonts/needed.json](/home/user/investment-lab/assets/fonts/needed.json) — 400 と 700 のフォントを合わせて、全248ファイル中82ファイルを収録しました。対象フォントの合計は **1,169,860 バイト（約1.12 MiB）** です。
- [sw.js](/home/user/investment-lab/sw.js) — バージョンを `2026-12-05-2` に更新しました。アプリの事前キャッシュ完了後、保存済みのフォントを除いて最大6件ずつ同時に取得します。フォントの取得に失敗しても、残りの取得とインストールは続行します。
- [tests/offline.test.js](/home/user/investment-lab/tests/offline.test.js) — 一覧の再生成結果、ファイルの実在・重複・太さ・件数、Unicode 範囲の3形式と範囲外・空文字列の処理を検証するテストを追加しました。

## テスト結果

`npm test` は全7テストファイルで成功しました。個別では既存59件と追加3件の計62件が成功しました。`node tools/font-list.mjs --check` も成功しました。

## 指示書と違う点・判断したこと・残った問題

指示書との差分はありません。フォントの事前保存は `event.waitUntil` 内で完了を待ち、失敗がインストール結果に影響しない方式を採用しました。ブラウザでのオフライン動作は未確認です。
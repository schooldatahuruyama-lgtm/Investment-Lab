# Codex 実装報告

## 変更したファイル

| ファイル | 変更内容 |
|---|---|
| [js/config.js](/home/user/investment-lab/js/config.js) | 保存する金額の上限 `MAX_MONEY` を 1 兆円に設定しました。 |
| [js/data.js](/home/user/investment-lab/js/data.js) | 外貨を 100 ユニオンドルで 1 口とし、開始価格を 15,000 円に変更しました。 |
| [js/market.js](/home/user/investment-lab/js/market.js) | 全商品の価格を整数円にそろえ、金利ニュースを発表月から翌月への預金価格に反映しました。 |
| [js/portfolio.js](/home/user/investment-lab/js/portfolio.js) | 売買と評価を整数円で計算し、取得代金 `cost` から平均買値と評価損益を算出するよう変更しました。最終月の売買を拒否し、重複する取引理由を除きます。 |
| [js/store.js](/home/user/investment-lab/js/store.js) | 金額と数量の範囲、取引月の上限と順序、終了フラグ、取引理由を検証します。 |
| [js/chart.js](/home/user/investment-lab/js/chart.js) | 目盛りを最大 12 個、再計算を最大 60 回に制限し、計算不能時は安全な固定目盛りを返します。 |
| [js/app.js](/home/user/investment-lab/js/app.js) | 売却時の平均買値を `cost / qty` から求め、取引履歴と注文画面の代金を整数価格と数量の積で表示します。 |
| [tests/chart.test.js](/home/user/investment-lab/tests/chart.test.js) | 極端な値や非有限値を渡した場合の目盛りを検証しました。 |
| [tests/market.test.js](/home/user/investment-lab/tests/market.test.js) | 100 個の種で全商品の整数価格を確認し、金利ニュースの反映時期を検証しました。 |
| [tests/portfolio.test.js](/home/user/investment-lab/tests/portfolio.test.js) | 外貨の分割購入と一括売却、同月の 300 回の売買、取得代金の按分、保存データの拒否条件を検証しました。 |
| [sw.js](/home/user/investment-lab/sw.js) | `npm run stamp` で `VERSION` を更新しました。 |
| [assets/fonts/needed.json](/home/user/investment-lab/assets/fonts/needed.json) | `npm run stamp` で必要な文字の一覧を再生成しました。 |

## テスト結果

- `npm test` は 7 ファイルすべて成功しました。個別テストも追加実行し、77 件すべて成功しました。
- `node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` はともに成功しました。
- `git diff --check` は成功しました。

## 指示書と違う点・判断したこと・残った問題

- 指示書との差異や残った問題はありません。
- 買い足し後の保有数も保存時の数量上限に収まるよう、購入可能数と注文処理の両方に上限を適用しました。
- 一部売却時は、上限に近い取得代金でも 1 円単位の丸めを正確に行えるよう、取得代金を商と余りに分けて按分しました。
# 実装指示書: 計算の部分のレビュー指摘の修正

## 目的

`.ai-review/20261204-205225_round1.md` の指摘 1〜5 を直す。まだ公開前で、利用者の保存データはないので、保存の形の移行は考えなくてよい。

## 1. 価格をすべて整数の円にする（指摘 #1）

原因は、外貨（`x_union`）だけ価格が小数 2 けたで、売買ごとの丸めと評価の丸めが合わないこと。**すべての商品の価格を整数の円にする。**

- `js/data.js` の `x_union`: `start: 15000`、`unit: '口'`、`digits` を消す。`desc` を「外国「ユニオン連邦」のお金。100 ユニオンドルを 1 口として売買する。円安になると円で見た価値が上がり、円高になると下がる。」にする。ほかの商品は変えない。
- `js/market.js`: 価格は必ず整数に丸める（`digits` の扱いを消す）。
- `js/portfolio.js`: `price * qty` はいつも整数になるので、`yen()` での丸めに頼らない形にする。`buy`・`sell`・`maxBuy`・`valuation` の金額が、すべて「整数の価格 × 整数の数量」の足し引きだけになること。`avgCost` は小数のままでよい（表示用）。評価損益 `pnl` は `value - Math.round(avgCost * qty)` ではなく、保有ごとに**買った代金の合計**を持って出す: `holdings[id]` に `cost`（整数。買うたびに代金を足し、売るたびに `Math.round(cost * 売る数 / 売る前の数)` を引く。全部売ったら保有ごと消す）を足し、`pnl = value - cost`、`avgCost = cost / qty` とする。`holdings[id].avgCost` は保存から消し、`valuation` の戻り値の `avgCost`・`pnl`・`pnlPct` は今の名前のまま出す。
- `js/store.js` の `validate`: `holdings[id]` は `{ qty: 正の整数, cost: 0 以上の整数 }`。`cash`・`startCash`・`assetHistory` の各値・`trades[].price` は整数。
- `js/format.js`・`js/app.js`: `product.digits` と `holding.avgCost` を使っている所を、上の形に合わせる（表示の文・クラス名・DOM は変えない。外貨の単位が「口」になるだけ）。`format.price` は残してよい（`digits` がなければ 0 けた）。
- `docs/mockups/phase1-mockup.html`: `hold.avgCost` などを使っている所が動かなくなる場合だけ、同じ見た目のまま最小限で合わせる。

テスト:
- `tests/market.test.js`: 100 個の種で、すべての商品のすべての月の価格が整数。
- `tests/portfolio.test.js`: 指摘の再現（外貨を 1 口ずつ 2 回買う → 総資産が変わらない → まとめて売る → 現金が買う前と同じ）。乱数で 300 回の売買（分けて買う・分けて売る・月を進めない）をして、月を進めない間は総資産が 1 円も変わらないこと。一部を売ったあとの `cost` が 0 以上の整数で、全部売ると保有が消えること。
- 既存のテストのうち、`avgCost` を保存の中から読んでいる所は `valuation` の戻り値で確かめる形に直す。

## 2. 金額の上限と、グラフの目盛り（指摘 #2）

- `js/config.js` に `MAX_MONEY: 1e12` を足す。
- `js/store.js` の `validate`: `startCash` は `config.CASHES` のどれか。`cash`・`assetHistory` の各値・`holdings[].cost` は 0 以上 `MAX_MONEY` 以下の整数。`trades[].price` は 1 以上 `MAX_MONEY` 以下の整数。`trades[].qty` と `holdings[].qty` は `config.MAX_QTY` 以下。
- `js/chart.js` の `scale`: 入力から有限でない数を除く（今のまま）。`min`・`max`・`step` が有限でない、または `step <= 0` のときは、`{ min: 0, max: 1, step: 1, ticks: [0, 1] }` に相当する安全な値を返す。目盛りの数は最大 12（こえるなら `step` を 2 倍にしてやり直す。くり返しは 60 回まで）。どんな入力でも無限ループにならないこと。
- テスト: `scale([0, Number.MAX_VALUE], 200)`・`scale([-Number.MAX_VALUE, Number.MAX_VALUE], 200)`・`scale([1e308, 1e308], 200)`・`scale([NaN, Infinity], 200)` がすぐ返り、`ticks` がすべて有限で 12 個以下。`assetHistory` に `Number.MAX_VALUE`・`1e13`・`1.5` をふくむ保存データは `validate` で落ちる。

## 3. 取引の月（指摘 #3）

- `validate`: すべての取引で `0 <= trade.month <= state.month`。取引の月は並びの順に小さくならない（前の取引より前の月はだめ）。
- テスト: 今の月が 0 で月 3 の取引をふくむデータ、月が逆順のデータが落ちる。

## 4. 終了の印と理由（指摘 #4）

- `validate`: `finished === (month >= months)` でなければ落とす。
- `validate`: 取引の `reasons` は、1 つ以上で、すべて `data.REASONS` の id、重複なし。`other` をふくむなら `note.trim()` が空でない。
- `js/portfolio.js` の `check`: `state.finished` に加えて、`state.month >= state.months` のときも `finished` を返す。`reasons` の重複は取りのぞいて記録する。
- テスト: 最後の月で `finished: false` のデータが落ちる。そのような状態を直接渡しても `buy`・`sell` が `finished` を返す。理由なし・知らない理由・文のない `other` の取引をふくむデータが落ちる。

## 5. 金利が効く月（指摘 #5）

- `js/market.js`: `rates[i]` を「月 `i - history` のニュースを反映したあとの金利（その月から次の月への預金の増え方に使う）」にそろえる。つまり、月 m に金利のニュースが出たら、月 m → m+1 の預金の価格の増え方から新しい金利になる。`rates` の長さは `steps + 1` のまま（最後の月も、その月のニュースを反映した値）。
- 画面（`js/app.js` の定期預金の「今の金利」）は `rates[month + history]` を使っているので、同じ月のニュースが出た時点で新しい金利が見える。そこは変えなくてよいはずだが、ずれていたら合わせる。
- テスト: `generateMarket(seed, 12, { forced: { 0: ['rate_up'] }, debug: true })` で、月 0 の `rate_up` の倍率が正のとき、`rates[history] > rates[history - 1]` で、月 0 → 1 の預金の増え方が、月 −1 → 0 の増え方以上であること（丸めがあるので、いくつかの種のうち、月 0→1 の増分が旧金利の増分より大きくなる種が 1 つ以上あることも確かめる）。金利のニュースがない月は `rates` が前の月と同じ。

## 守ること

- 上に書いたファイルだけを変える: `js/config.js`・`js/data.js`・`js/market.js`・`js/portfolio.js`・`js/store.js`・`js/chart.js`・`js/format.js`・`js/app.js`・`docs/mockups/phase1-mockup.html`・`tests/*.test.js`。変えたら `npm run stamp` を実行して `sw.js` の `VERSION` と `assets/fonts/needed.json` を新しくする（`sw.js` のほかの所は変えない）。
- 画面の文・クラス名・DOM の形は変えない。
- git の状態を変えない。ネットワークからパッケージを足さない。

## 完了の条件

`npm test` がすべて成功する（今の 67 件と、追加した分）。`node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` が成功する。報告に、変更したファイル・テストの結果・指示書と違う点を書く。

# Investment Lab（投資体験アプリ）アプリ情報

更新: 2026-12-05

## 入口

| | URL |
|---|---|
| 生徒の画面 | https://schooldatahuruyama-lgtm.github.io/Investment-Lab/ |
| 先生の画面 | https://schooldatahuruyama-lgtm.github.io/Investment-Lab/teacher.html |
| 練習用（本物の Firebase を使わない） | 上の URL の最後に `?demo=1` |
| GitHub | https://github.com/schooldatahuruyama-lgtm/Investment-Lab |
| Firebase の決まりの画面 | https://console.firebase.google.com/project/investment-lab-9b25f/database/investment-lab-9b25f-default-rtdb/rules |
| 自作アプリの棚 | https://claude.ai/artifact/5ypDdzQ1dWwkTDM9o4W4JN |

- 公開は GitHub の `main` から（GitHub Pages）。
- Firebase のプロジェクト: `investment-lab-9b25f`。先生のパスワードは、ここにもコードにも書かない。

## できること

- **1 人で**: 架空のお金で売買し、月を進める。記録は端末の中だけ。通信が切れても動く。
- **授業ルーム**: 先生がルームを作り、生徒は 6 文字の参加コードと出席番号で参加（名前は入れない）。
- **モード**: 投資を体験する／資産形成（給料・貯金・積立）／人生設計（病気・失業などのできごとも）。
- **市場**: 架空の市場／現実の市場（最近の為替の記録）／過去の再現（2008 年の金融危機のころ など 5 つ）。
- **月の進め方**: 先生が進める／生徒が進める（先生が決めた月まで）／自動で進む（1〜3 分ごと）。
- **先生の操作**: ニュースを起こす、使える商品をえらぶ、学習評価（6 観点の案。順位は出さない）、CSV 出力。
- 先生が用意した月ごとの価格の表（CSV）を、商品として取りこめる（5 つまで）。

## 知っておくこと

- 実際の記録なのは**為替だけ**（米ドル・ユーロ・オーストラリアドル。ヨーロッパ中央銀行の参考レート）。会社と株価は、どの市場でも架空。
- 給料・税金・生活費は、学習用のおおよその数字（`js/config.js` の `LIFE`）。
- 実際のできごとの年表（24 件）は `js/real-data.js` の `events`。
- 1 つの記録の取引は 1,000 件まで。
- 新しい版は、ページを読み込み直すと入る。

## 手入れ

- 為替の記録を新しくする: `npm run rates` → `npm run stamp` → `main` に push。
- 決まりを変えたとき: `docs/setup/rules.json` を Firebase の「ルール」にはり付けて公開（手順は `docs/setup/firebase.md`）。
- テスト: `npm test`。

## 確認の状況（2026-12-05）

- 本物の Firebase で、生徒側（参加・売買・積立・保存）と先生側（月送り・ニュース・学習評価・CSV）を確認済み。
- まだ: 実機の iPad（Safari）での確認。
- 確認用のルーム（３年 C・D・E・F 組、39 番が入っている）は、不要なら消す。

## くわしい資料

- 進みと決めたこと: `README.md`
- 要件: `docs/requirements.md`
- 設計書: `docs/superpowers/specs/`
- モックアップ: `docs/mockups/`

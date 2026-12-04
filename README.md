# Investment Lab（仮称）

中学生が仮想のお金で投資を体験する、学習用の Web アプリ。本物のお金は使わない。出てくる会社や商品はすべて架空。

- 要件: `docs/requirements.md`
- 設計: `docs/superpowers/specs/2026-12-04-investment-lab-phase1-design.md`
- 計画: `docs/superpowers/plans/2026-12-04-investment-lab-phase1.md`
- 開発のルール: `CLAUDE.md`・`AGENTS.md`

## 使い方

`index.html` をブラウザで開く（ビルドなし。GitHub Pages に置けばそのまま動く）。記録は端末の中（localStorage）だけに保存される。

## テスト

```
npm test
```

## 今の状態（2026-12-05）

Phase 1 は公開済み: https://schooldatahuruyama-lgtm.github.io/Investment-Lab/

### 公開後の確認結果（2026-12-05、版 `2026-12-04-edf1f478d4`）

公開先を Chromium（幅 1180px と 390px）で開いて確かめた。

| 確かめたこと | 結果 |
|---|---|
| はじめる → 買う → 月を進める → 売る | できた（取引 2 件が記録される） |
| 読み込み直して続きから | できた（保存の内容が同じ） |
| 通信を切って開く（ホーム・マーケット・商品の詳細） | 開けた。UD フォントも出る |
| 外部への通信・エラー | なし |
| グラフの文字（目盛り・「はじめの資金」） | 切れない |

実物の iPad（Safari）では、まだ確かめていない。

### Phase 2（授業運営機能）の進み

設計書: `docs/superpowers/specs/2026-12-05-investment-lab-phase2-design.md`。3 段階に分けて作る。

| 段階 | 内容 | 状態 |
|---|---|---|
| 2a | ルームの作成と参加、生徒の記録の保存、先生が参加の状況と 1 人の記録を見る | 実装済み。練習用のしくみで確認済み。**本物の Firebase では未確認**（準備は `docs/setup/firebase.md`） |
| 2b | 月の進め方、先生が起こすニュース、使える商品 | これから |
| 2c | 学習評価、クラス全体の傾向、CSV 出力、保存期間 | これから |

- 練習用: アドレスの最後に `?demo=1` を付けると、本物の Firebase を使わずに授業ルームを試せる（記録はその端末の中だけ）。先生の画面は `teacher.html?demo=1`。
- Firebase の設定（`js/cloud-config.js`）が空の間、「授業に参加する」は使えない。1 人で遊ぶモードは今までどおり動く。
- 残っている点: 端末に保存できず通信も切れているときに「授業から出る」を押すと、確認の文が「記録は残り…」のままになる（送っていない記録は消える）。2b で直す。

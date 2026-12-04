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

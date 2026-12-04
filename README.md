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

Phase 1 のうち、計算（市場・売買・保存）と画面（10 画面）ができている。残りは、オフライン対応（Service Worker）と公開（GitHub Pages）。

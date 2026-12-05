# Phase 2c-1 の修正（レビュー round 1 の指摘 1 と、追加 1 件）

## 目的
`.ai-review/20261205-032407_round1.md` の指摘への対応。もとの指示書は `.ai-tasks/20261205-032000_phase2c-logic.md`。

## 変更内容（`js/assess.js`・`js/config.js` と `tests/assess.test.js` だけ）
1. **金融知識**: チュートリアルは、とばしても `tutorialDone` が真になるので、段階の計算に使わない。A: 売買した商品の種類 `types >= knowledgeTypesA`。B: `types >= knowledgeTypesB`。それ以外（取引 0 件をふくむ）は C。`why` は「売買した商品の種類: 3 種類（チュートリアル: 終えたか、とばした）」／「…（チュートリアル: まだ）」。取引が 0 件のときは「まだ取引がありません（チュートリアル: …）」。
2. **CSV のファイル名の日付**: `assess.csvName(meta, kind, now)` の日付は、UTC ではなく端末の時こく（`new Date(now)` の `getFullYear`・`getMonth`・`getDate`）で作る。

## 守ること
- ほかの観点の計算・ほかのファイルは変えない。git の操作はしない。

## 端の場合とテスト
- `tutorialDone: true` で取引 0 件 → 6 観点とも C。`tutorialDone` が真でも偽でも、同じ取引なら金融知識の段階が同じ。種類の数がしきい値ちょうど・1 つ下。
- `csvName`: 端末の時こくで日付が変わるさかい目（テストは `TZ` に頼らず、`new Date(年, 月, 日, 0, 30)` と `23, 30` で作った時こくを渡し、その日の日付になること）。

## 完了の条件
- `npm test` が、版の確認のテストを除いてすべて成功する。

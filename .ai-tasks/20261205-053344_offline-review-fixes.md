# 実装指示書: オフライン対応のレビュー指摘の修正

## 目的

`.ai-review/20261204-203241_round1.md` の指摘 1〜3 を直す。

## 変更するファイルと内容

### `sw.js`

1. **入口だけを扱う（指摘 #1）**: ページの移動（`request.mode === 'navigate'`）は、URL のパスがスコープの直下の `./`（スコープそのもの）か `index.html` のときだけ扱う。それ以外のページ（`docs/` の下など）への移動は `respondWith` を呼ばない。入口かどうかの判断を `isAppEntry(url, scope) → boolean` に分け、Node から読めるように出す（クエリと `#` は無視する）。
2. **同じ版の組で返す（指摘 #2）**:
   - 入口への移動は、まず `CACHE_NAME` の `index.html` を返す。なければネットワーク。ネットワークから取ったものを**キャッシュに書きこまない**。
   - JS・CSS などスコープの中のファイルも、`CACHE_NAME` を先に見る（今のまま）。実行中に `CACHE_NAME` の中身を書きかえる処理があれば、なくす。`CACHE_NAME` に書きこむのは `install` だけ。
   - `install` で `PRECACHE` を取るときは `new Request(path, { cache: 'reload' })` を使う（ブラウザの古いキャッシュを拾わない）。
   - `VERSION` は、`tools/release-stamp.mjs`（下）が書きこむ。形は `'<日付>-<ハッシュの先頭 10 文字>'`。
3. **フォントの先取りを install から外す（指摘 #3）**: `install` が待つのは `PRECACHE` の保存と `skipWaiting()` だけ。`needed.json` の先取りは、`message` の `{ type: 'prefetch-fonts' }` を受けたときに始め、`event.waitUntil` で処理が終わるまで生かす。中身（同時に 6 つ、失敗しても続ける、最大 300、パスの確認）は今のまま。

### `js/app.js`（登録の所だけ）

`navigator.serviceWorker.ready` のあと、今の `cache-fonts` を送る所で、あわせて `{ type: 'prefetch-fonts' }` も送る。

### `tools/release-stamp.mjs`（新規）

- `node tools/release-stamp.mjs` : `sw.js` の `PRECACHE` にあるファイル（`'./'` を除く）を名前順に読み、「パス + NUL + 中身」をつないだものの SHA-256 を出す。`sw.js` の `const VERSION = '...'` の行を `'<今日の日付 YYYY-MM-DD>-<ハッシュの先頭 10 文字>'` に書きかえる。ハッシュが今の `VERSION` の後ろと同じなら、日付も変えず何も書きかえない。
- `node tools/release-stamp.mjs --check` : ハッシュが `VERSION` の後ろと同じなら終了コード 0、ちがえば 1 で「sw.js の VERSION が古い。node tools/release-stamp.mjs を実行する」と出す。
- `export function stampHash(root, paths) → string` を出す。外部のパッケージを使わない。`sw.js` 自身はハッシュに入れない。
- 実行して、今の `sw.js` の `VERSION` を新しくしておく。

### `package.json`

`"scripts"` に `"stamp": "node tools/font-list.mjs && node tools/release-stamp.mjs"` を足す。`test` は変えない。

### テスト（`tests/offline.test.js`）

- `VERSION` の後ろのハッシュが、`stampHash` で作り直したものと同じ（アプリのファイルを変えて `npm run stamp` を忘れると失敗する）。
- `isAppEntry`: スコープ `https://x.github.io/Investment-Lab/` で、`…/Investment-Lab/`・`…/Investment-Lab/index.html`・`…/Investment-Lab/?a=1`・`…/Investment-Lab/index.html#x` は真。`…/Investment-Lab/docs/mockups/phase1-mockup.html`・`…/Investment-Lab/docs/`・`…/other/`・`…/Investment-Lab/index.html.bak` は偽。
- `sw.js` の文字の中に `cache.put` があるのは、フォントのキャッシュに入れる所だけであること（`CACHE_NAME` への `put` がない）。確かめ方は、`sw.js` から「install 以外で `CACHE_NAME` を開いて書きこむ関数」が出ていないことを、できる範囲で（文字の検索でよい）。

## 守ること

- 上に書いたファイルだけを変える。`js/app.js` は登録の所だけ。
- git の状態を変えない。ネットワークからパッケージを足さない。

## 完了の条件

`npm test` がすべて成功する（今の 62 件と、追加した分）。`node tools/release-stamp.mjs --check` と `node tools/font-list.mjs --check` が成功する。報告に、変更したファイル・テストの結果・指示書と違う点を書く。

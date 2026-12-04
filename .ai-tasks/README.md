# .ai-tasks

Claude Code が書いた実装指示書と、Codex の実装報告（`..._result.md`）を置く。

## Codex のクラウド版（chatgpt.com/codex）に頼むとき

1. GitHub の `Investment-Lab` をつなぎ、ブランチ `claude/investment-experience-app-gctnno` をえらぶ。
2. 次のように頼む:

   > AGENTS.md の「実装を頼まれたとき」に従い、`.ai-tasks/<指示書>.md` のとおりに実装してください。終わったら `npm test` を実行し、指示書の「報告の形式」（`tools/codex-implement-prompt.md`）で、報告を `.ai-tasks/<指示書>_result.md` に保存してください。

3. Codex が作ったプルリクエスト（またはブランチ）を、Claude Code が確認する。

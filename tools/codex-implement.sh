#!/usr/bin/env bash
# codex-implement.ps1 と同じことを、Linux（クラウドのセッション）で行う。
# 使い方: bash tools/codex-implement.sh .ai-tasks/xxx.md
# Codex は workspace-write のサンドボックスで動く（このフォルダの中だけ書きこめる）。
set -euo pipefail
task="${1:?使い方: bash tools/codex-implement.sh .ai-tasks/<指示書>.md}"
root="$(cd "$(dirname "$0")/.." && pwd)"
case "$task" in /*) path="$task" ;; *) path="$root/$task" ;; esac
[ -f "$path" ] || { echo "codex-implement: 指示書がありません: $task" >&2; exit 2; }
path="$(realpath "$path")"
case "$path" in "$root/.ai-tasks/"*) ;; *) echo "codex-implement: 指示書は .ai-tasks/ の中に置いてください。" >&2; exit 2 ;; esac
command -v codex >/dev/null || { echo "codex-implement: codex が見つかりません。" >&2; exit 3; }
out="${path%.md}_result.md"
[ ! -e "$out" ] || { echo "codex-implement: 報告がすでにあります: $out（新しい指示書を書いてください）" >&2; exit 5; }
rel="${path#$root/}"
python3 - "$root/tools/codex-implement-prompt.md" "$path" "$rel" <<'PY' | codex exec --sandbox workspace-write --ephemeral --color never -C "$root" -o "$out" - >/dev/null
import sys
tpl = open(sys.argv[1], encoding='utf-8').read()
task = open(sys.argv[2], encoding='utf-8').read()
sys.stdout.write(tpl.replace('{{TASK_FILE}}', sys.argv[3]).replace('{{TASK}}', task))
PY
[ -f "$out" ] || { echo "codex-implement: Codex の実装が失敗しました。" >&2; exit 1; }
echo "Result saved: $out"

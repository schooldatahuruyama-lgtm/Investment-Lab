#!/usr/bin/env bash
# codex-review.ps1 と同じことを、Linux（クラウドのセッション）で行う。読み取り専用でレビューし、.ai-review/ に保存する。
# 使い方:
#   bash tools/codex-review.sh 1 ["対象"] ["補足"]
#   bash tools/codex-review.sh 2 ["対象"] ["補足"] [.ai-review/xxx_round1.md]
# レビューは 1 サイクルにつき 2 回まで。
set -euo pipefail
round="${1:?使い方: bash tools/codex-review.sh <1|2> [対象] [補足] [前回のレビュー]}"
target="${2:-}"
note="${3:-}"
previous="${4:-}"
if [ "$round" != "1" ] && [ "$round" != "2" ]; then
  echo "codex-review: Round は 1 か 2。3 回目は行わず、残った指摘をユーザーに報告する。" >&2; exit 2
fi
root="$(cd "$(dirname "$0")/.." && pwd)"
dir="$root/.ai-review"
mkdir -p "$dir"
command -v codex >/dev/null || { echo "codex-review: codex が見つかりません。" >&2; exit 3; }
[ -n "$target" ] || target="Uncommitted changes (git status / git diff). If there are no commits yet, review all files in this folder."
[ -n "$note" ] || note="(none)"
if [ "$round" = "2" ]; then
  if [ -z "$previous" ]; then
    previous="$(ls "$dir"/*_round1*.md 2>/dev/null | sort | tail -1 || true)"
    [ -n "$previous" ] || { echo "codex-review: .ai-review/ に round1 がありません。先に 1 を行ってください。" >&2; exit 4; }
  fi
  [ -f "$previous" ] || { echo "codex-review: 前回のレビューがありません: $previous" >&2; exit 4; }
  previous="$(realpath "$previous")"
  case "$previous" in "$dir/"*) ;; *) echo "codex-review: 前回のレビューは .ai-review/ の中のものにしてください。" >&2; exit 4 ;; esac
fi
out="$dir/$(date +%Y%m%d-%H%M%S)_round${round}.md"
[ ! -e "$out" ] || { echo "codex-review: 出力先がすでにあります: $out" >&2; exit 5; }
python3 - "$root/tools/codex-review-prompt.md" "$target" "$note" "$round" "$previous" <<'PY' | codex exec --sandbox read-only --ephemeral --color never -C "$root" -o "$out" - >/dev/null
import sys
tpl = open(sys.argv[1], encoding='utf-8').read()
target, note, rnd, prev = sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
prev_section = ''
round2 = ''
if rnd == '2':
    prev_section = "## Previous review (round 1) and Claude Code's response\n\n" + open(prev, encoding='utf-8').read()
    round2 = "## Status of round 1 findings (write this section in Japanese)\n| # | Status (resolved / unresolved / not needed and justified) | Comment |\n|---|---|---|\n"
sys.stdout.write(tpl.replace('{{TARGET}}', target).replace('{{NOTE}}', note).replace('{{PREVIOUS}}', prev_section)
                 .replace('{{ROUND}}', rnd).replace('{{ROUND2_SECTION}}', round2))
PY
[ -f "$out" ] || { echo "codex-review: Codex のレビューが失敗しました。" >&2; exit 1; }
echo "Review saved: $out"

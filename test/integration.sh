#!/bin/bash
# 通しの試験：仮の HOME と見本の Vault で、setup → doctor → 検索 → commit で自動更新 → uninstall を回し、元に戻ったかを確かめる。
# 本物の ~/.claude・~/.codex・~/.config/qmd・Vault には触らない（HOME と CODEX_HOME を仮のフォルダにする）。
# qmd・git が要る。claude・codex は入っていれば MCP の登録まで確かめる。
#   bash test/integration.sh [qwen|gemma] [ja|en] [--no-codex]
# モデルは本物の ~/.cache/qmd/models をリンクで見せて、落とし直さない（無ければ初回だけ落とす）
set -euo pipefail
MODEL=${1:-gemma}; LANG_=${2:-en}; EXTRA=${3:-}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
REAL_MODELS="$HOME/.cache/qmd/models"
T=$(mktemp -d "${TMPDIR:-/tmp}/raguin-it.XXXX")
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) WIN=1 ;; *) WIN= ;; esac
if [ -n "$WIN" ]; then
  # Windows の claude・codex・agy・Node の os.homedir() は HOME でなく USERPROFILE を見る。変えないと本物の設定に書く
  REAL_MODELS="$(cygpath -u "$USERPROFILE")/.cache/qmd/models"
  T=$(cygpath -m "$T")
  export USERPROFILE="$T/home" APPDATA="$T/home/AppData/Roaming" LOCALAPPDATA="$T/home/AppData/Local"
fi
export HOME="$T/home" CODEX_HOME="$T/home/.codex"
mkdir -p "$HOME/.cache/qmd" "$HOME/.claude" "$CODEX_HOME" "$T/vault/Ideas" "$T/vault/Private"
if [ -d "$REAL_MODELS" ]; then
  # Git Bash の ln -s は既定でコピーになる（モデル 1GB 超を写してしまう）ので、Windows ではジャンクションにする
  if [ -n "$WIN" ]; then cmd //c "mklink /J $(cygpath -w "$HOME/.cache/qmd/models") $(cygpath -w "$REAL_MODELS")" >/dev/null
  else ln -s "$REAL_MODELS" "$HOME/.cache/qmd/models"; fi
fi
printf '# existing instructions\n' > "$HOME/.claude/CLAUDE.md"
printf '# existing codex instructions\n' > "$CODEX_HOME/AGENTS.md"
printf '# Aquarium simulator\nA UE5 game where you walk through a realistic aquarium.\n' > "$T/vault/Ideas/aquarium.md"
printf '# Ricochet puzzle\nBounce a ball off walls into the goal. Limited number of bounces.\n' > "$T/vault/Ideas/ricochet.md"
printf '# Secret\nThe passphrase is sunflower-4821.\n' > "$T/vault/Private/secret.md"
git -C "$T/vault" init -q && git -C "$T/vault" add -A && git -C "$T/vault" -c user.name=t -c user.email=t@example.com commit -qm init
fail() { echo "✗ $*"; exit 1; }
R="node $ROOT/bin/raguin.mjs"

$R setup --vault "$T/vault" --name itest --exclude Private --model "$MODEL" --lang "$LANG_" ${EXTRA} --yes > "$T/setup.log" 2>&1 || { cat "$T/setup.log"; fail setup; }
echo "✓ setup"
$R doctor --name itest > "$T/doctor.log" 2>&1 || { cat "$T/doctor.log"; fail doctor; }
echo "✓ doctor"
grep -qE 'Private/\*\*' "$HOME/.config/qmd/itest.yml" || fail "exclude が Private/** になっていない"
[ -z "$(qmd --index itest search 'passphrase sunflower' --format files 2>/dev/null)" ] || fail "Private のメモが検索に出た"
found() { local out; out=$(qmd --index itest search "$1" --format files 2>/dev/null || true); [[ "$out" == *"$2"* ]]; }  # pipefail で grep -q が SIGPIPE を起こさないように
found 'ricochet bounce' ricochet || fail "ノートが検索で出ない"
echo "✓ 検索（Private は出ない）"
grep -q 'raguin:itest start' "$HOME/.claude/CLAUDE.md" || fail "CLAUDE.md に指示が無い"
if [[ "$EXTRA" == *"--gpu cpu"* ]]; then
  grep -q 'export QMD_FORCE_CPU=1' "$HOME/.config/raguin/refresh-itest.sh" || fail "自動更新のスクリプトに QMD_FORCE_CPU が無い"
  echo "✓ GPU の指定（--gpu cpu）が自動更新に入った"
fi
if [[ "$EXTRA" == *--mcp-cpu* || "$EXTRA" == *"--gpu cpu"* ]]; then
  if command -v claude >/dev/null; then out=$(claude mcp get itest 2>&1 || true); [[ "$out" == *QMD_FORCE_CPU* ]] || fail "Claude の登録に QMD_FORCE_CPU が無い"; fi
  if command -v codex >/dev/null && [[ "$EXTRA" != *--no-codex* ]]; then out=$(codex mcp get itest 2>&1 || true); [[ "$out" == *QMD_FORCE_CPU* ]] || fail "Codex の登録に QMD_FORCE_CPU が無い"; fi
  if command -v agy >/dev/null && [[ "$EXTRA" != *--no-agy* ]]; then grep -q QMD_FORCE_CPU "$HOME/.gemini/config/mcp_config.json" || fail "agy の登録に QMD_FORCE_CPU が無い"; fi
  echo "✓ MCP の登録に QMD_FORCE_CPU=1 が入った"
fi
if command -v agy >/dev/null && [[ "$EXTRA" != *--no-agy* ]]; then
  grep -q 'raguin:itest start' "$HOME/.gemini/GEMINI.md" || fail "GEMINI.md に指示が無い"
  agy mcp list </dev/null 2>/dev/null | grep -q '^itest ' || fail "agy に MCP が登録されていない"
fi
printf '# Music editor\nSuggest the next note with probabilities.\n' > "$T/vault/Ideas/music.md"
git -C "$T/vault" add -A && git -C "$T/vault" -c user.name=t -c user.email=t@example.com commit -qm add
for i in $(seq 60); do grep -q Done "$HOME/.cache/qmd/raguin-itest.log" 2>/dev/null && [ ! -d "$HOME/.cache/qmd/raguin-itest.lock" ] && break; sleep 1; done
found 'music next note' music || fail "commit のあとに索引が新しくならない"
echo "✓ commit で自動更新"
$R uninstall --name itest --purge-index --yes > "$T/uninstall.log" 2>&1 || { cat "$T/uninstall.log"; fail uninstall; }
[ "$(cat "$HOME/.claude/CLAUDE.md")" = "# existing instructions" ] || fail "CLAUDE.md が元に戻らない"
[ "$(cat "$CODEX_HOME/AGENTS.md")" = "# existing codex instructions" ] || fail "AGENTS.md が元に戻らない"
[ -z "$(ls "$T/vault/.git/hooks" | grep -v sample || true)" ] || fail "フックが残った"
[ -z "$(ls "$HOME/.config/qmd" 2>/dev/null)" ] || fail "qmd の設定が残った: $(ls "$HOME/.config/qmd")"
[ -z "$(ls "$HOME/.cache/qmd" | grep -v '^models$' || true)" ] || fail "索引・記録が残った: $(ls "$HOME/.cache/qmd")"
[ -z "$(ls "$HOME/.config/raguin" 2>/dev/null)" ] || fail "raguin の記録が残った"
if command -v claude >/dev/null; then claude mcp get itest >/dev/null 2>&1 && fail "Claude の MCP が残った"; fi
if command -v codex >/dev/null; then codex mcp get itest >/dev/null 2>&1 && fail "Codex の MCP が残った"; fi
if command -v agy >/dev/null; then agy mcp list </dev/null 2>/dev/null | grep -q '^itest ' && fail "agy の MCP が残った"; fi
[ ! -e "$HOME/.gemini/GEMINI.md" ] || fail "GEMINI.md が残った（raguin が作ったファイルは、空になれば消す）"
echo "✓ uninstall で元に戻った"
[ -n "$WIN" ] && [ -e "$HOME/.cache/qmd/models" ] && cmd //c "rmdir $(cygpath -w "$HOME/.cache/qmd/models")"  # ジャンクションだけ外す（先の本物のモデルは消さない）
rm -rf "$T"
echo "通しの試験：すべて通った（${MODEL}・${LANG_} ${EXTRA}）"

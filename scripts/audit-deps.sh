#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Аудит безопасности зависимостей по всем пакетам монорепо.
# Запускайте регулярно (CI и/или раз в неделю).
#   ./scripts/audit-deps.sh
#   ./scripts/audit-deps.sh --fix    # попытаться автоматически обновить
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PKGS=("server" "web" "mobile")
FIX="${1:-}"
FAIL=0

for p in "${PKGS[@]}"; do
  DIR="$ROOT/$p"
  [ -f "$DIR/package.json" ] || { echo "skip $p (нет package.json)"; continue; }
  echo "──────────────────────────────────────────────"
  echo "📦 npm audit: $p"
  echo "──────────────────────────────────────────────"
  ( cd "$DIR" && npm audit --audit-level=high ) || FAIL=1
  if [ "$FIX" = "--fix" ]; then
    echo "🔧 npm audit fix: $p"
    ( cd "$DIR" && npm audit fix ) || true
  fi
  # Список устаревших пакетов (информативно).
  echo "📅 Устаревшие зависимости в $p:"
  ( cd "$DIR" && npm outdated ) || true
done

echo "──────────────────────────────────────────────"
if [ "$FAIL" -ne 0 ]; then
  echo "❌ Найдены уязвимости уровня high/critical. Исправьте перед релизом."
  exit 1
fi
echo "✅ Критических уязвимостей не найдено."

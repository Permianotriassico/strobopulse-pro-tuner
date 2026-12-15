#!/usr/bin/env bash
set -euo pipefail

# Idempotent bootstrap script for Antigravity Cloud Remote Conversations (Linux).
# Installs OpenCode v2 CLI, ensures PATH visibility, checks API key presence
# (without printing secrets), and runs a zero-token --dry-run smoke test.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.opencode/bin:$HOME/.local/bin:/usr/local/bin:$PATH"

log() {
  printf '[setup-cloud-opencode] %s\n' "$*"
}

# 1. Verify Node.js >= 18
if ! command -v node >/dev/null 2>&1; then
  log "ERROR: Node.js is required (>= 18) but was not found on PATH." >&2
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  log "ERROR: Node.js >= 18 required, found $(node -v)." >&2
  exit 1
fi
log "Node.js $(node -v) detected."

# 2. Locate or install OpenCode v2 CLI
find_opencode() {
  if command -v opencode >/dev/null 2>&1; then
    command -v opencode
    return 0
  fi
  for candidate in "$HOME/.opencode/bin/opencode" "$HOME/.local/bin/opencode" "/usr/local/bin/opencode"; do
    if [ -x "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

OC_BIN="$(find_opencode || true)"
if [ -z "$OC_BIN" ]; then
  log "Installing OpenCode v2 CLI..."
  if command -v curl >/dev/null 2>&1; then
    if ! curl -fsSL https://opencode.ai/v2/install | bash; then
      log "WARNING: curl installer exited non-zero; checking PATH and npm fallback..."
    fi
  fi
  OC_BIN="$(find_opencode || true)"
fi

if [ -z "$OC_BIN" ] && command -v npm >/dev/null 2>&1; then
  log "Fallback: installing @opencode/cli via npm..."
  npm install -g @opencode/cli
  OC_BIN="$(find_opencode || true)"
fi

if [ -z "$OC_BIN" ]; then
  log "ERROR: OpenCode installation failed. Check outbound network access to opencode.ai or npm registry." >&2
  exit 1
fi

# 3. Expose opencode on common non-login PATH locations
if [ "$OC_BIN" != "/usr/local/bin/opencode" ] && [ -w "/usr/local/bin" ]; then
  ln -sf "$OC_BIN" /usr/local/bin/opencode
  OC_BIN="/usr/local/bin/opencode"
fi

for rc in "$HOME/.bashrc" "$HOME/.profile"; do
  if [ -f "$rc" ] && ! grep -q '\.opencode/bin' "$rc"; then
    printf '\nexport PATH="$HOME/.opencode/bin:$HOME/.local/bin:$PATH"\n' >> "$rc"
  fi
done

log "OpenCode ready at $OC_BIN ($("$OC_BIN" --version 2>/dev/null || echo 'version unknown'))."

# 4. Check API key presence (never print key values)
if [ -n "${OPENCODE_API_KEY:-}" ]; then
  log "OPENCODE_API_KEY is set (OpenCode Go ready)."
elif [ -n "${DEEPSEEK_API_KEY:-}" ]; then
  CURRENT_MODEL="$(node -e "try{const j=JSON.parse(require('fs').readFileSync('$REPO_ROOT/opencode.json','utf8'));console.log(j.model||'')}catch{}" 2>/dev/null || true)"
  if [[ "$CURRENT_MODEL" == opencode-go/* ]]; then
    log "WARNING: DEEPSEEK_API_KEY is set, but opencode.json still sets model=\"$CURRENT_MODEL\" (OpenCode Go). Update opencode.json to \"deepseek/deepseek-chat\" or pass --model deepseek/deepseek-chat."
  else
    log "DEEPSEEK_API_KEY is set (current model: ${CURRENT_MODEL:-default})."
  fi
else
  log "WARNING: Neither OPENCODE_API_KEY nor DEEPSEEK_API_KEY is set. Add one in Antigravity Project Settings -> Environment."
fi

# 5. Zero-token wrapper smoke test
cd "$REPO_ROOT"
log "Running zero-token dry-run..."
node scripts/oc-delegate.mjs --agent explorer --prompt "test" --dry-run

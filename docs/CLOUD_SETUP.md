# Cloud Remote Conversations Setup Guide (Scheme A)

This guide configures Google Antigravity **Cloud Remote Conversations (Remote Agents)** to invoke **Headless OpenCode (DeepSeek)** inside the isolated Linux cloud container.

---

## 1. Connect This Repository in Antigravity Cloud
1. Open Antigravity Remote Agents (`antigravity.google.com` or the Antigravity App Remote workspace selector).
2. Connect GitHub repository: `Permianotriassico/forantigravityremote`.

---

## 2. Configure API Key in Antigravity Cloud Settings (Never Commit Keys!)

Go to **Project Settings → Environment** (or global **Settings → Environment**) in Antigravity:

### Option A (Default): OpenCode Go (`opencode-go/deepseek-v4.1-flash`)
Add an **Environment Variable**:
```text
OPENCODE_API_KEY=<your-opencode-go-api-key>
```
- `opencode.json` is already fixed to `"model": "opencode-go/deepseek-v4.1-flash"`.
- No further config changes needed.

### Option B (Optional Switch): DeepSeek Official API
If you later want to switch from OpenCode Go to DeepSeek's official API:
1. Add an **Environment Variable** in Antigravity Cloud Settings:
   ```text
   DEEPSEEK_API_KEY=<your-deepseek-official-api-key>
   ```
2. Update `"model"` in `opencode.json`:
   ```json
   "model": "deepseek/deepseek-chat"
   ```
   *(Or for a single run without editing `opencode.json`, pass `--model deepseek/deepseek-chat` to `scripts/oc-delegate.mjs`.)*

> **Security Tip**: Never hardcode `OPENCODE_API_KEY` or `DEEPSEEK_API_KEY` in `opencode.json`, `.env`, or `.agents/environment.json`. Keep `.env` untracked (already listed in `.gitignore`).

---

## 3. Bootstrap OpenCode CLI Inside the Cloud Container

In your first Cloud Remote Conversation for this repository, run **`/env-setup`** (Antigravity's built-in environment configurator) and instruct it to include:
```bash
bash scripts/setup-cloud-opencode.sh
```
`/env-setup` will inspect the Linux container, verify installation, and save `.agents/environment.json` in the exact schema expected by Antigravity Cloud so future remote containers boot with `opencode` pre-installed.

You can also run `bash scripts/setup-cloud-opencode.sh` manually at any time — it is idempotent:
- Verifies Node.js >= 18
- Installs OpenCode v2 CLI (`curl -fsSL https://opencode.ai/v2/install | bash`, falling back to `npm install -g @opencode/cli` if needed)
- Exposes `opencode` on `PATH` (and `scripts/oc-delegate.mjs` also auto-detects `~/.opencode/bin/opencode` and `~/.local/bin/opencode`)
- Verifies `opencode --version` and checks that an API key env var is present (without printing its value)
- Runs a zero-token `--dry-run` check

---

## 4. Cloud Smoke Tests

### Test 1: Zero-Token Dry Run
```bash
node scripts/oc-delegate.mjs --agent explorer --prompt "test" --dry-run
```
Expected: `"ok": true`, `"status": "dry_run"`, `"command_preview"` starts with the resolved Linux `opencode` binary path.

### Test 2: Live Read-Only Recon (`explorer`)
```bash
node scripts/oc-delegate.mjs \
  --agent explorer \
  --prompt "Summarize top-level files and entry points in under 80 words."
```
Expected: compact JSON with `"ok": true`, non-empty `session_id`, valid `usage`, and full log saved under `.opencode-logs/`.

### Optional: Persistent `opencode serve` in Cloud
OpenCode v2 automatically uses its built-in background service when no explicit server is running (`attached: false`, no password required).
If you explicitly start `opencode serve --port 4096` inside a long-lived container, OpenCode v2.5.1 requires setting the same `OPENCODE_PASSWORD` environment variable on both server and client.

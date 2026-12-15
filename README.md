# forantigravityremote — Cloud Antigravity × Headless OpenCode (DeepSeek)

Template repository configured for **Google Antigravity Cloud Remote Conversations (Linux)** working with **Headless OpenCode (DeepSeek)** via anti-token-leak delegation scripts.

## Repository Layout

```text
.
├── AGENTS.md                                  # Cloud routing constitution for Antigravity
├── opencode.json                              # OpenCode V2 config (opencode-go/deepseek-v4.1-flash + 3 agents)
├── .agents/
│   └── skills/
│       └── opencode-delegate/
│           └── SKILL.md                       # Cloud delegation SOP (repo-relative paths)
├── scripts/
│   ├── setup-cloud-opencode.sh                # Idempotent Linux OpenCode v2 bootstrap script
│   ├── oc-delegate.mjs                        # Zero-dep anti-token-leak wrapper (Linux/macOS/Windows)
│   ├── oc-worktree.mjs                        # Parallel FE/BE git worktree CLI
│   └── oc-worktree.sh                         # POSIX wrapper for oc-worktree.mjs
├── docs/
│   ├── CLOUD_SETUP.md                         # Antigravity Cloud setup, API key & DeepSeek switch guide
│   └── WORKTREE_WORKFLOW.md                   # Parallel worktree SOP & conflict recovery
├── .env.opencode.example                      # Environment variable reference (never commit real keys)
└── .gitignore                                 # Ignores .opencode-logs/ and local .env files
```

## Quick Start (Cloud Remote Conversation)

1. Configure `OPENCODE_API_KEY` in Antigravity **Project Settings → Environment** (or see [docs/CLOUD_SETUP.md](docs/CLOUD_SETUP.md) for switching to `DEEPSEEK_API_KEY`).
2. Run `/env-setup` in your first cloud session so Antigravity registers `bash scripts/setup-cloud-opencode.sh` in `.agents/environment.json`.
3. Verify zero-token dry-run:
   ```bash
   node scripts/oc-delegate.mjs --agent explorer --prompt "test" --dry-run
   ```

See [docs/CLOUD_SETUP.md](docs/CLOUD_SETUP.md) for full details.

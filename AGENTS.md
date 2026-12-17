# AGENTS.md — Antigravity Remote × Headless OpenCode (DeepSeek) Routing Constitution

## 1. Role Split (Hard Redlines)
This repository is configured for **Google Antigravity (Cloud Remote Conversations / Linux container)** as the Visual Architect & Final Reviewer, paired with **Headless OpenCode (DeepSeek)** as the Backend, Reconnaissance, and Test-Fix Engine.

| Domain | Owner | Rule |
| :--- | :--- | :--- |
| UI layout, design system, animations, mock interactions | **Antigravity** | Build cleanly with `mockMode` first; do not mix backend business logic. |
| Browser E2E visual & console verification | **Antigravity** | Inspect real rendering; send backend/API failures back to OpenCode. |
| Reading > 3 backend/unknown files or long logs | **OpenCode (`explorer`)** | Antigravity MUST NOT burn quota reading large subtrees directly. |
| Backend routes, DB/SQL, auth, queues, API glue, state wiring | **OpenCode (`backend-worker`)** | Must strictly obey shared contract files (`shared/types.ts` / OpenAPI). |
| Typecheck, ESLint, build, and unit-test repair loops | **OpenCode (`gate-fixer`)** | Delegate iterative "fix → re-run → fix" loops until exit code is 0. |
| `git commit` / `git merge` / rollback | **Antigravity ONLY** | OpenCode is strictly forbidden from committing. |

## 2. Cloud Delegation Protocol
- **Always invoke OpenCode through `node scripts/oc-delegate.mjs`** (repo-relative path) — never run raw `opencode run` directly in terminal (prevents stdout token bloat and hangs).
- **Pre-flight in fresh cloud containers**: If `opencode` is not installed yet in the container, run `bash scripts/setup-cloud-opencode.sh` once before delegating.
- **Fixed Model & Thinking Depth Policy**: All delegated tasks are fixed to `opencode-go/deepseek-v4.1-flash` using OpenCode V2 `#variant` syntax (`<baseModel>#<variant>`), with thinking depth strictly limited to **`high` (default, 240s timeout)** and **`max` (480s default timeout)** — **`low` and `none` are strictly forbidden** and rejected by `scripts/oc-delegate.mjs` (do not pass `--tier` unless explicitly configured; see `docs/CLOUD_SETUP.md` if switching to DeepSeek official API).
  - Use default `high` (`#high`) for `explorer`, `gate-fixer`, and routine `backend-worker` tasks.
  - Escalate to `--variant max` (`#max`) for complex cross-file refactors, deep architecture/concurrency logic, or stubborn bugs, e.g.:
    `node scripts/oc-delegate.mjs --agent backend-worker --variant max --prompt-file .opencode-logs/brief.md --verify "pnpm typecheck && pnpm test"`
- For detailed delegation briefs, session reuse, and parallel worktrees, load the skill: **`.agents/skills/opencode-delegate/SKILL.md`**.
- **Contract-First**: Lock and commit `shared/types.ts` (or OpenAPI/Zod schema) before starting parallel frontend/backend work.
- **One Feature, One Clean Commit**: Review `git diff --stat` and `verify.exit_code === 0` from the delegate JSON before committing. If OpenCode drifts, revert cleanly with `git checkout -- <path>` rather than patching over bad output.

## 3. Session Hygiene (Quota Protection)
- Keep Antigravity sessions focused on a single feature or UI module; commit and start a fresh session once verified.
- When browser testing or verification catches a backend bug, **reuse the previous `session_id`** via `--session <id>` so DeepSeek hits warm Prompt Cache instead of re-reading the codebase.
- Never paste raw multi-hundred-line logs into Antigravity chat; point `explorer` or `gate-fixer` to the log file path instead.

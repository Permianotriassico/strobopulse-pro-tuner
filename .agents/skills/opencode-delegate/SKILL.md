---
name: opencode-delegate
description: Delegate codebase reconnaissance, backend implementation, API wiring, and iterative build/lint/test repair loops to headless OpenCode (DeepSeek) via scripts/oc-delegate.mjs in cloud Remote Conversations. Use whenever a task involves reading more than 3 files, writing backend/API/state code, fixing typecheck/test failures, or running parallel git worktree tasks.
---

# opencode-delegate (Cloud Remote Container)

Use this skill inside Antigravity **Cloud Remote Conversations** (Linux sandbox) to offload high-token, multi-turn engineering work to headless **OpenCode (DeepSeek)** while preserving Antigravity quota for UI architecture, design craft, and verification.

> **Pre-flight Check**: If `opencode` is not installed yet in a fresh cloud container, run:
> ```bash
> bash scripts/setup-cloud-opencode.sh
> ```
> Then invoke delegation using the repo-relative path `node scripts/oc-delegate.mjs`.

## 1. Choose the Right Headless Agent, Model & Thinking Depth

| Agent (`--agent`) | When to Use | Model & Thinking Depth (`#variant`) |
| :--- | :--- | :--- |
| `explorer` | Need to trace call chains across >3 files, inspect DB schema, or diagnose a long stack trace (read-only). | `opencode-go/deepseek-v4.1-flash#high` (default `high`) |
| `backend-worker` | Implement backend endpoints, business logic, data scripts, API client glue, state stores, or unit tests. | `opencode-go/deepseek-v4.1-flash#high` (default `high`; escalate to `--variant max` for complex cross-file refactors, deep architecture/concurrency logic, or stubborn bugs) |
| `gate-fixer` | Fix `tsc --noEmit`, ESLint, build, or test failures in an iterative loop until exit code is 0. | `opencode-go/deepseek-v4.1-flash#high` (default `high`) |

> **Fixed Model & Strict Thinking Depth Policy**:
> - All delegated tasks are fixed to `opencode-go/deepseek-v4.1-flash` using OpenCode V2 `#variant` syntax (`--model <baseModel>#<variant>`).
> - Thinking depth (`--variant`) is **strictly limited to `high` (default, 240s timeout) and `max` (480s default timeout when `--timeout` / `OC_TIMEOUT_SEC` are unset)**. **`low` and `none` are strictly forbidden** and rejected immediately by `scripts/oc-delegate.mjs`.
> - **Escalation rule**: Keep `explorer`, `gate-fixer`, and routine `backend-worker` tasks on the default `high`. Upgrade to `--variant max` only for complex cross-file refactors, deep architecture/concurrency logic, or stubborn bugs.
> - Do NOT pass `--tier` (avoids unused-env warnings). If this repository is switched to DeepSeek's official API (`DEEPSEEK_API_KEY`), update `"model"` in `opencode.json` per `docs/CLOUD_SETUP.md`.

## 2. Write a Self-Contained Brief (Mandatory 5 Fields)

Headless OpenCode **cannot see Antigravity's chat history**. Before calling `scripts/oc-delegate.mjs`, write a concise brief to `.opencode-logs/brief.md` (overwrite per task) containing all 5 sections:

```markdown
# Task Brief
- **Goal**: <1-2 sentences defining exact deliverable>
- **Source of Truth / Target Files**: <e.g., shared/types.ts, server/routes/orders.ts>
- **Forbidden Files (DO NOT TOUCH)**: <e.g., src/components/**, src/views/**, src/pages/**, **/*.css, AGENTS.md>
- **Verification Command**: <e.g., pnpm typecheck && pnpm test -- orders>
- **Output Format**: Return changed file list, verification exit status, and any contract gaps (max 150 words).
```

> **Non-standard Frontend Directory Fallback**: `opencode.json` locks `**/components/**`, `**/styles/**`, and style extensions (`*.css`, `*.scss`, `*.less`, `*.svg`). For custom UI folders (such as `src/views/**`, `src/pages/**`, `app/**`), always list them explicitly in `Forbidden Files` above (and optionally add them to `opencode.json`).

## 3. Exact Invocation Patterns (Linux / Cloud)

Always call via `node scripts/oc-delegate.mjs` so raw logs are offloaded to `.opencode-logs/` and only a compact JSON summary returns to Antigravity.

### A. Read-Only Codebase Recon (`explorer`, default `high`)
```bash
node scripts/oc-delegate.mjs \
  --agent explorer \
  --prompt-file .opencode-logs/brief.md
```

### B. Routine Backend / API Implementation (`backend-worker`, default `high`)
```bash
node scripts/oc-delegate.mjs \
  --agent backend-worker \
  --prompt-file .opencode-logs/brief.md \
  --verify "pnpm typecheck && pnpm test"
```

### C. Complex Refactor / Deep Architecture / Concurrency / Stubborn Bug (`--variant max`)
Use `--variant max` when tackling cross-file refactors, deep architecture/concurrency logic, or stubborn bugs. `scripts/oc-delegate.mjs` automatically passes `--model opencode-go/deepseek-v4.1-flash#max` and relaxes the default timeout from `240s` to `480s` (when `--timeout` and `OC_TIMEOUT_SEC` are not set):
```bash
node scripts/oc-delegate.mjs \
  --agent backend-worker \
  --variant max \
  --prompt-file .opencode-logs/brief.md \
  --verify "pnpm typecheck && pnpm test"
```

### D. Incremental Fix Loop (Prompt Cache Reuse!)
When verification catches a backend bug, **always pass the `session_id` returned by the previous JSON output** so DeepSeek reuses its warm prefix cache:

```bash
node scripts/oc-delegate.mjs \
  --agent backend-worker \
  --session "<previous_session_id>" \
  --prompt "Verification failed with: <paste 10-line error>. Fix and re-run verification." \
  --verify "pnpm typecheck && pnpm test"
```

### E. Deterministic Build/Test Repair (`gate-fixer`, default `high`)
```bash
node scripts/oc-delegate.mjs \
  --agent gate-fixer \
  --prompt "Run pnpm typecheck && pnpm lint && pnpm test and fix all errors until exit code is 0." \
  --verify "pnpm typecheck && pnpm lint && pnpm test"
```

### F. Parallel Worktree Delegation
When running backend work in a separate `git worktree` (see `docs/WORKTREE_WORKFLOW.md`), pass `--cwd`:
```bash
node scripts/oc-delegate.mjs \
  --agent backend-worker \
  --cwd "../<repo>-wt-<feature>-be" \
  --prompt-file .opencode-logs/brief.md \
  --verify "pnpm typecheck && pnpm test"
```

## 4. Mandatory Acceptance & Git Discipline

After `scripts/oc-delegate.mjs` returns JSON:
1. Check `ok === true` and `verify.exit_code === 0` (when verification was requested).
2. Inspect `changed_files` — confirm no frontend visual components, stylesheets, or governance files were modified.
3. Run `git diff --stat` (and spot-check key hunks if needed).
4. **Commit rule**:
   - If clean and verified → Antigravity performs `git add` + `git commit`.
   - If `status === "verify_failed"` → send `verify.tail` back via `--session <session_id>` (max 2 retries; if still failing, inspect and tighten the brief).
   - If OpenCode drifted out of scope → immediately discard with `git checkout -- <path>` and tighten the brief before retrying.
5. **Never inspect full `.opencode-logs/*.log` inside Antigravity** unless a delegated retry failed twice; if deeper diagnosis is needed, send `explorer` to inspect the log file.

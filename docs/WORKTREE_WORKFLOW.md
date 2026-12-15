# Parallel Frontend/Backend Workflow with `git worktree`

This workflow lets **Antigravity** build UI components in the main repository while **Headless OpenCode (DeepSeek)** builds backend logic and tests in an isolated sibling worktree—zero file lock collisions, zero wasted idle time.

## Directory Convention

```text
parent-folder/
├── my-app/                       # Main worktree (branch: main / feat/xxx-fe) -> Antigravity ONLY
│   ├── shared/types.ts           # Locked API contract (committed before branching)
│   ├── src/components/           # UI & styles (Antigravity builds with mockMode)
│   ├── scripts/oc-delegate.mjs   # Anti-token-leak dispatcher
│   └── scripts/oc-worktree.mjs   # Worktree lifecycle CLI
└── my-app-wt-orders-be/          # Sibling worktree (branch: feat/orders-be) -> OpenCode ONLY
    ├── server/                   # Backend routes, DB, services (DeepSeek edits here)
    └── tests/                    # Unit & integration tests (DeepSeek loops until green)
```

## 6-Step Zero-Conflict Execution Loop

### Step 1: Lock & Commit the Shared Contract
Draft `shared/types.ts` (or OpenAPI / Zod schema) first. Commit it on your main branch so both worktrees inherit the exact same contract:
```bash
git add shared/types.ts
git commit -m "chore(contract): lock orders API schema"
```

### Step 2: Spawn the Backend Worktree
```bash
node scripts/oc-worktree.mjs create orders --copy-env
```
If your backend needs dependencies installed in the new worktree, run your package manager once inside the sibling directory (`pnpm install --frozen-lockfile` is near-instant thanks to pnpm's global store).

### Step 3: Run Both Agents in Parallel
- **Terminal / Background (OpenCode + DeepSeek)**:
  Write `.opencode-logs/brief.md` specifying the contract, target backend directories, and test command, then launch:
  ```bash
  node scripts/oc-delegate.mjs \
    --agent backend-worker \
    --cwd "../my-app-wt-orders-be" \
    --prompt-file .opencode-logs/brief.md \
    --verify "pnpm typecheck && pnpm test"
  ```
- **Antigravity IDE (Main Worktree)**:
  Simultaneously build the frontend UI, styling, and `mockMode` interactions against `shared/types.ts`. When visually verified, commit your frontend work on the main branch:
  ```bash
  git add src/
  git commit -m "feat(orders): frontend UI with mockMode"
  ```

### Step 4: Verify & Merge Backend Worktree
Once `oc-delegate.mjs` returns `"ok": true`:
```bash
node scripts/oc-worktree.mjs status
node scripts/oc-worktree.mjs merge orders
```
`merge` automatically commits verified backend edits onto `feat/orders-be` and merges them cleanly into your main branch. Because Antigravity stayed in UI directories and `backend-worker` is denied from UI directories in `opencode.json`, merges are conflict-free by construction.

### Step 5: Wire Real API & Run Browser E2E
1. Switch `mockMode` off (or delegate API client wiring to `backend-worker` in main repo).
2. Run one short Antigravity Browser Use session to click through the live flow.
3. Route any Console/Network 500 errors back to OpenCode with `--session <session_id>` (warm Prompt Cache!). Route CSS/layout tweaks directly to Antigravity.

### Step 6: Clean Up Worktree
```bash
node scripts/oc-worktree.mjs clean orders
```

## Conflict & Rollback Safety Net
- **If `shared/types.ts` must change mid-flight**: Stop, update & commit on main, then run `git rebase main` inside the backend worktree before resuming DeepSeek.
- **If OpenCode drifts badly**: Discard the entire backend attempt without touching your frontend work:
  ```bash
  node scripts/oc-worktree.mjs clean orders --force
  ```

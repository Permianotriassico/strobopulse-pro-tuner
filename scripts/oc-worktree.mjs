#!/usr/bin/env node
/**
 * oc-worktree.mjs — Parallel git worktree helper for Antigravity (FE) + OpenCode (BE)
 *
 * Commands:
 *   node scripts/oc-worktree.mjs create <feature> [--copy-env]
 *   node scripts/oc-worktree.mjs status
 *   node scripts/oc-worktree.mjs verify <feature> --cmd "<verify command>"
 *   node scripts/oc-worktree.mjs merge <feature> [--squash]
 *   node scripts/oc-worktree.mjs clean <feature> [--force]
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    encoding: 'utf8',
    stdio: opts.inherit ? 'inherit' : 'pipe',
    cwd: opts.cwd || process.cwd(),
    shell: Boolean(opts.shell),
  });
}

function out(res) {
  return typeof res.stdout === 'string' ? res.stdout : '';
}

function getRepoRoot() {
  const res = run('git', ['rev-parse', '--show-toplevel']);
  if (res.error || res.status !== 0) {
    console.error('Error: Not inside a git repository.');
    process.exit(1);
  }
  return out(res).trim();
}

function getCurrentBranch(cwd) {
  const res = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd });
  if (res.status !== 0) return '';
  return out(res).trim();
}

function sanitizeFeature(name) {
  const raw = (name || '').trim();
  if (!raw || raw.startsWith('-')) {
    console.error('Error: Provide a valid <feature> name (letters, numbers, -, _).');
    process.exit(1);
  }
  const clean = raw
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
  if (!clean) {
    console.error('Error: Provide a valid <feature> name (letters, numbers, -, _).');
    process.exit(1);
  }
  return clean;
}

function getPaths(repoRoot, feature) {
  const repoName = path.basename(repoRoot);
  const parentDir = path.dirname(repoRoot);
  const branch = `feat/${feature}-be`;
  const wtDir = path.join(parentDir, `${repoName}-wt-${feature}-be`);
  return { branch, wtDir };
}

function isDirty(cwd) {
  const res = run('git', ['status', '--porcelain'], { cwd });
  if (res.error || res.status !== 0) {
    const detail = (res.stderr || res.error?.message || '').trim();
    console.error(`Error: git status failed in ${cwd}${detail ? `: ${detail}` : ''}`);
    process.exit(1);
  }
  return out(res).trim().length > 0;
}

function cmdCreate(args) {
  const feature = sanitizeFeature(args[0] || '');
  const copyEnv = args.includes('--copy-env');
  const repoRoot = getRepoRoot();
  const { branch, wtDir } = getPaths(repoRoot, feature);

  if (isDirty(repoRoot)) {
    console.error(
      'Error: Main worktree has uncommitted changes.\n' +
        'Commit your shared contract (e.g. shared/types.ts) first so both FE and BE start from the exact same baseline.'
    );
    process.exit(1);
  }

  if (fs.existsSync(wtDir)) {
    console.error(`Error: Worktree directory already exists: ${wtDir}`);
    process.exit(1);
  }

  const addRes = run('git', ['worktree', 'add', '-b', branch, wtDir], { cwd: repoRoot, inherit: true });
  if (addRes.status !== 0) {
    process.exit(addRes.status || 1);
  }

  if (copyEnv) {
    for (const envName of ['.env', '.env.local']) {
      const src = path.join(repoRoot, envName);
      const dst = path.join(wtDir, envName);
      if (fs.existsSync(src) && !fs.existsSync(dst)) {
        fs.copyFileSync(src, dst);
        console.log(`Copied ${envName} into worktree.`);
      }
    }
  }

  console.log('\nWorktree ready for parallel backend delegation:');
  console.log(`  Branch:   ${branch}`);
  console.log(`  Path:     ${wtDir}`);
  console.log('\nNext step (run OpenCode in background while Antigravity builds UI in main repo):');
  console.log(
    `  node scripts/oc-delegate.mjs --agent backend-worker --cwd "${wtDir}" --prompt-file .opencode-logs/brief.md --verify "pnpm typecheck && pnpm test"`
  );
}

function cmdStatus() {
  const repoRoot = getRepoRoot();
  const res = run('git', ['worktree', 'list', '--porcelain'], { cwd: repoRoot });
  if (res.status !== 0) {
    console.error(res.stderr);
    process.exit(1);
  }

  const blocks = out(res)
    .trim()
    .split(/\r?\n\r?\n/)
    .filter((b) => b.trim());
  const rows = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const wtLine = lines.find((l) => l.startsWith('worktree '));
    const brLine = lines.find((l) => l.startsWith('branch '));
    const prunable = lines.some((l) => l.startsWith('prunable'));
    if (!wtLine) continue;
    const dir = wtLine.slice('worktree '.length).trim();
    const branch = brLine ? brLine.slice('branch '.length).replace('refs/heads/', '').trim() : '(detached)';
    let dirtyFiles = 0;
    if (!fs.existsSync(dir)) {
      dirtyFiles = prunable ? 'missing (prunable)' : 'missing';
    } else {
      const dirtyRes = run('git', ['status', '--porcelain'], { cwd: dir });
      if (dirtyRes.error || dirtyRes.status !== 0) {
        dirtyFiles = 'error';
      } else {
        const text = out(dirtyRes).trim();
        dirtyFiles = text ? text.split(/\r?\n/).length : 0;
      }
    }
    rows.push({ branch, dirty_files: dirtyFiles, path: dir });
  }
  console.table(rows);
}

function cmdVerify(args) {
  const feature = sanitizeFeature(args[0] || '');
  const cmdIdx = args.indexOf('--cmd');
  const verifyCmd = cmdIdx >= 0 ? args[cmdIdx + 1] : '';
  if (!verifyCmd) {
    console.error('Error: Provide --cmd "<verification command>"');
    process.exit(1);
  }
  const repoRoot = getRepoRoot();
  const { wtDir } = getPaths(repoRoot, feature);
  if (!fs.existsSync(wtDir)) {
    console.error(`Error: Worktree not found: ${wtDir}`);
    process.exit(1);
  }
  console.log(`Running verification in ${wtDir}: ${verifyCmd}`);
  const res = run(verifyCmd, [], { cwd: wtDir, shell: true, inherit: true });
  // spawnSync sets status=null when the command could not be started, which must count as failure.
  if (res.error) {
    console.error(res.error.message);
    process.exit(1);
  }
  process.exit(typeof res.status === 'number' ? res.status : 1);
}

function cmdMerge(args) {
  const feature = sanitizeFeature(args[0] || '');
  const squash = args.includes('--squash');
  const repoRoot = getRepoRoot();
  const { branch, wtDir } = getPaths(repoRoot, feature);

  if (!fs.existsSync(wtDir)) {
    console.error(`Error: Worktree not found: ${wtDir}`);
    process.exit(1);
  }

  if (isDirty(wtDir)) {
    console.log(`Reviewing unstaged backend changes in ${wtDir}:`);
    run('git', ['status', '--short'], { cwd: wtDir, inherit: true });
    run('git', ['diff', '--stat'], { cwd: wtDir, inherit: true });

    // Never auto-commit local logs or copied env files, even if they are not gitignored.
    const addRes = run(
      'git',
      [
        'add',
        '-A',
        '--',
        '.',
        ':(exclude).opencode-logs',
        ':(exclude).env',
        ':(exclude).env.local',
      ],
      { cwd: wtDir }
    );
    if (addRes.error || addRes.status !== 0) {
      console.error(addRes.stderr || addRes.error?.message || 'git add failed');
      process.exit(typeof addRes.status === 'number' && addRes.status !== 0 ? addRes.status : 1);
    }

    const stagedCheck = run('git', ['diff', '--cached', '--quiet'], { cwd: wtDir });
    if (stagedCheck.status === 1) {
      const commitRes = run('git', ['commit', '-m', `feat(${feature}): backend implementation via opencode`], {
        cwd: wtDir,
        inherit: true,
      });
      if (commitRes.status !== 0) {
        process.exit(typeof commitRes.status === 'number' && commitRes.status !== 0 ? commitRes.status : 1);
      }
    } else if (stagedCheck.status !== 0) {
      console.error(stagedCheck.stderr || 'Failed to inspect staged changes.');
      process.exit(1);
    } else {
      console.log('Worktree only has ignored/local files (.opencode-logs, .env*); nothing to commit.');
    }
  }

  if (isDirty(repoRoot)) {
    console.error('Error: Main worktree has uncommitted frontend changes. Commit them before merging backend.');
    process.exit(1);
  }

  const mainBranch = getCurrentBranch(repoRoot);
  if (!mainBranch || mainBranch === 'HEAD') {
    console.error('Error: Main worktree is in detached HEAD state. Checkout the target branch before merging.');
    process.exit(1);
  }

  const aheadRes = run('git', ['rev-list', '--count', `${mainBranch}..${branch}`], { cwd: repoRoot });
  const ahead = aheadRes.status === 0 ? Number(out(aheadRes).trim()) : 0;
  if (!ahead) {
    console.error(`Error: Branch ${branch} has no new commits to merge into ${mainBranch}.`);
    process.exit(1);
  }

  console.log(`Merging ${branch} into ${mainBranch}...`);
  const mergeArgs = squash
    ? ['merge', '--squash', branch]
    : ['merge', '--no-ff', branch, '-m', `merge(${feature}): integrate backend worktree`];
  const mergeRes = run('git', mergeArgs, { cwd: repoRoot, inherit: true });
  if (mergeRes.status !== 0) {
    console.error(
      '\nMerge conflict detected! Check whether shared/types.ts or a UI file was touched on both sides.\n' +
        'Resolve conflicts in main worktree, commit, then run: node scripts/oc-worktree.mjs clean ' +
        feature
    );
    process.exit(1);
  }

  console.log('\nMerge succeeded!');
  if (squash) {
    console.log(`Run: git commit -m "feat(${feature}): integrate backend"`);
  }
  console.log(`When E2E browser verification passes, clean up with:\n  node scripts/oc-worktree.mjs clean ${feature}`);
}

function cmdClean(args) {
  const feature = sanitizeFeature(args[0] || '');
  const force = args.includes('--force');
  const repoRoot = getRepoRoot();
  const { branch, wtDir } = getPaths(repoRoot, feature);

  if (fs.existsSync(wtDir)) {
    const rmArgs = force ? ['worktree', 'remove', '--force', wtDir] : ['worktree', 'remove', wtDir];
    const rmRes = run('git', rmArgs, { cwd: repoRoot, inherit: true });
    if (rmRes.error || rmRes.status !== 0) {
      console.error('Tip: Pass --force if the worktree has untracked files you want to discard.');
      process.exit(typeof rmRes.status === 'number' && rmRes.status !== 0 ? rmRes.status : 1);
    }
  }

  // Prune stale worktree records BEFORE deleting the branch; otherwise git refuses to delete
  // a branch that still appears to be checked out in a now-missing worktree directory.
  run('git', ['worktree', 'prune'], { cwd: repoRoot });

  const delFlag = force ? '-D' : '-d';
  const delRes = run('git', ['branch', delFlag, branch], { cwd: repoRoot, inherit: true });
  if (delRes.error || delRes.status !== 0) {
    console.error(
      `Worktree cleaned, but branch ${branch} could not be deleted (it may be unmerged). ` +
        `Re-run with --force to delete it.`
    );
    process.exit(typeof delRes.status === 'number' && delRes.status !== 0 ? delRes.status : 1);
  }
  console.log(`Cleaned up worktree and branch ${branch}.`);
}

function main() {
  const [subcmd, ...rest] = process.argv.slice(2);
  switch (subcmd) {
    case 'create':
      cmdCreate(rest);
      break;
    case 'status':
      cmdStatus();
      break;
    case 'verify':
      cmdVerify(rest);
      break;
    case 'merge':
      cmdMerge(rest);
      break;
    case 'clean':
      cmdClean(rest);
      break;
    default:
      console.log(`Usage:
  node scripts/oc-worktree.mjs create <feature> [--copy-env]
  node scripts/oc-worktree.mjs status
  node scripts/oc-worktree.mjs verify <feature> --cmd "<verify command>"
  node scripts/oc-worktree.mjs merge <feature> [--squash]
  node scripts/oc-worktree.mjs clean <feature> [--force]`);
      process.exit(subcmd ? 1 : 0);
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err && err.message ? err.message : String(err)}`);
  process.exit(1);
}

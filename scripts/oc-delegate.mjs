#!/usr/bin/env node
/**
 * oc-delegate.mjs — Anti-token-leak headless wrapper for OpenCode (DeepSeek)
 *
 * Designed to be called by Google Antigravity via terminal:
 * - Offloads full raw OpenCode logs to .opencode-logs/ (keeps Antigravity context tiny)
 * - Auto-attaches to an explicit `opencode serve` via `--server` when reachable (zero cold start + warm Prompt Cache)
 * - Supports `--session` / `--continue` for incremental bugfix loops
 * - Enforces hard timeout with process-tree cleanup (never hangs Antigravity)
 * - Runs optional deterministic `--verify` gate after edits
 * - Emits ONE compact JSON object to stdout
 *
 * Requirements: Node.js >= 18, `opencode` in PATH
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';

const ALLOWED_AGENTS = new Set(['explorer', 'backend-worker', 'gate-fixer']);
const ALLOWED_VARIANTS = new Set(['high', 'max']);
const DEFAULT_VARIANT = 'high';
const DEFAULT_MODEL = process.env.OC_DEFAULT_MODEL || 'opencode-go/deepseek-v4.1-flash';
const DEFAULT_SERVER_URL = process.env.OC_SERVER_URL || 'http://127.0.0.1:4096';
// OpenCode V2 uses --server; set OC_SERVER_FLAG=--attach if you run an older V1 CLI.
const SERVER_FLAG = process.env.OC_SERVER_FLAG || '--server';
const DEFAULT_TIMEOUT_HIGH_SEC = 240;
const DEFAULT_TIMEOUT_MAX_SEC = 480;
const ENV_TIMEOUT_SEC = (() => {
  const raw = process.env.OC_TIMEOUT_SEC;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
})();
const DEFAULT_TIMEOUT_SEC = ENV_TIMEOUT_SEC ?? DEFAULT_TIMEOUT_HIGH_SEC;
const MAX_SUMMARY_CHARS = 1400;
const MAX_VERIFY_TAIL_LINES = 30;

function printHelp() {
  console.error(`Usage:
  node scripts/oc-delegate.mjs --agent <explorer|backend-worker|gate-fixer> [options]

Options:
  --agent <name>          Required. One of: explorer, backend-worker, gate-fixer
  --prompt <text>         Task prompt text (use --prompt-file for multi-line briefs)
  --prompt-file <path>    Path to Markdown/text brief file
  --session <id>          Reuse an existing OpenCode session ID (saves Prompt Cache)
  --continue              Continue the last OpenCode session (-c)
  --tier <fast|reasoning> Select model via OC_MODEL_FAST or OC_MODEL_REASONING env
  --model <provider/id>   Explicit OpenCode model ID (default base: ${DEFAULT_MODEL}; optional #high|#max)
  --variant <high|max>    Thinking depth variant (default: ${DEFAULT_VARIANT}; only high or max allowed)
  --server <url>          OpenCode serve URL (alias: --attach; default: ${DEFAULT_SERVER_URL}; "none" disables)
                          (passes ${SERVER_FLAG} to opencode; set OC_SERVER_FLAG=--attach for older V1 CLIs)
  --cwd <dir>             Working directory (use for git worktree delegation)
  --verify <cmd>          Post-run verification shell command (e.g. "pnpm typecheck && pnpm test")
  --timeout <sec>         Hard timeout in seconds (default: ${DEFAULT_TIMEOUT_HIGH_SEC}s for high, ${DEFAULT_TIMEOUT_MAX_SEC}s for max unless OC_TIMEOUT_SEC is set)
  --dry-run               Print resolved command without invoking OpenCode
  -h, --help              Show help
`);
}

function parseArgs(argv) {
  const opts = {
    agent: '',
    prompt: '',
    promptFile: '',
    session: '',
    continueSession: false,
    tier: '',
    model: '',
    variant: '',
    variantExplicit: false,
    attach: DEFAULT_SERVER_URL,
    cwd: process.cwd(),
    verify: '',
    timeoutSec: null,
    timeoutExplicit: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for ${arg}`);
      }
      i += 1;
      return argv[i];
    };

    switch (arg) {
      case '--agent':
        opts.agent = next();
        break;
      case '--prompt':
        opts.prompt = next();
        break;
      case '--prompt-file':
        opts.promptFile = next();
        break;
      case '--session':
        opts.session = next();
        break;
      case '--continue':
      case '-c':
        opts.continueSession = true;
        break;
      case '--tier':
        opts.tier = next();
        break;
      case '--model':
      case '-m':
        opts.model = next();
        break;
      case '--variant':
        opts.variant = next();
        opts.variantExplicit = true;
        break;
      case '--server':
      case '--attach':
        opts.attach = next();
        break;
      case '--cwd':
        opts.cwd = path.resolve(next());
        break;
      case '--verify':
        opts.verify = next();
        break;
      case '--timeout':
        opts.timeoutSec = Number(next());
        opts.timeoutExplicit = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '-h':
      case '--help':
        printHelp();
        process.exit(0);
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function parseModelSpec(rawModel, sourceLabel) {
  const trimmed = String(rawModel || '').trim();
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx === -1) {
    return { baseModel: trimmed, embeddedVariant: '' };
  }
  const baseModel = trimmed.slice(0, hashIdx).trim();
  const embeddedVariant = trimmed.slice(hashIdx + 1).trim();
  if (!baseModel) {
    throw new Error(`Invalid ${sourceLabel} "${rawModel}": missing base model before "#".`);
  }
  if (!ALLOWED_VARIANTS.has(embeddedVariant)) {
    throw new Error(
      `Invalid variant "${embeddedVariant}" in ${sourceLabel} "${rawModel}". Allowed: ${Array.from(ALLOWED_VARIANTS).join(', ')} (low/none are forbidden).`
    );
  }
  return { baseModel, embeddedVariant };
}

function resolveModelAndVariant(opts, warnings) {
  if (opts.variantExplicit && !ALLOWED_VARIANTS.has(opts.variant)) {
    throw new Error(
      `Invalid --variant "${opts.variant}". Allowed: ${Array.from(ALLOWED_VARIANTS).join(', ')} (low/none are forbidden).`
    );
  }

  let rawModel = DEFAULT_MODEL;
  let sourceLabel = 'OC_DEFAULT_MODEL';
  if (opts.model) {
    rawModel = opts.model;
    sourceLabel = '--model';
  } else if (opts.tier) {
    const envKey = opts.tier === 'fast' ? 'OC_MODEL_FAST' : 'OC_MODEL_REASONING';
    const value = process.env[envKey];
    if (value) {
      rawModel = value;
      sourceLabel = envKey;
    } else {
      warnings.push(`${envKey} is not set; --tier ${opts.tier} was ignored and the default model will be used.`);
    }
  }

  const { baseModel, embeddedVariant } = parseModelSpec(rawModel, sourceLabel);
  if (!baseModel) {
    throw new Error(`Resolved base model from ${sourceLabel} is empty.`);
  }

  let variant = DEFAULT_VARIANT;
  if (opts.variantExplicit) {
    if (embeddedVariant && embeddedVariant !== opts.variant && sourceLabel === '--model') {
      warnings.push(`--variant ${opts.variant} overrides #${embeddedVariant} from --model "${opts.model}".`);
    }
    variant = opts.variant;
  } else if (embeddedVariant) {
    variant = embeddedVariant;
  }

  return {
    baseModel,
    variant,
    model: `${baseModel}#${variant}`,
  };
}

function resolveTimeoutSec(opts, variant) {
  if (opts.timeoutExplicit) {
    return opts.timeoutSec;
  }
  if (ENV_TIMEOUT_SEC !== null) {
    return ENV_TIMEOUT_SEC;
  }
  return variant === 'max' ? DEFAULT_TIMEOUT_MAX_SEC : DEFAULT_TIMEOUT_HIGH_SEC;
}

// Quote a single argument for cmd.exe (needed when spawning a Windows .cmd/.bat shim via shell: true).
function quoteCmdArg(value) {
  const str = String(value);
  if (str.length === 0) return '""';
  return `"${str.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

function resolveOpenCodeBin() {
  if (process.platform !== 'win32') {
    const whichRes = spawnSync('which', ['opencode'], { encoding: 'utf8' });
    if (whichRes.status === 0 && whichRes.stdout && whichRes.stdout.trim()) {
      return { cmd: whichRes.stdout.trim(), useShell: false };
    }
    const home = process.env.HOME || '';
    const candidates = [
      home ? path.join(home, '.opencode', 'bin', 'opencode') : '',
      home ? path.join(home, '.local', 'bin', 'opencode') : '',
      '/usr/local/bin/opencode',
    ];
    const isExecutable = (p) => {
      if (!p) return false;
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    };
    const found = candidates.find(isExecutable);
    return { cmd: found || 'opencode', useShell: false };
  }
  const whereRes = spawnSync('where', ['opencode'], { encoding: 'utf8' });
  if (whereRes.status === 0 && whereRes.stdout) {
    const candidates = whereRes.stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exe = candidates.find((c) => c.toLowerCase().endsWith('.exe'));
    if (exe) return { cmd: exe, useShell: false };
    const shim = candidates.find((c) => /\.(cmd|bat)$/i.test(c));
    if (shim) return { cmd: shim, useShell: true };
  }
  return { cmd: 'opencode', useShell: true };
}

function checkTcpReachable(urlStr, timeoutMs = 450) {
  return new Promise((resolve) => {
    if (!urlStr || urlStr === 'none' || urlStr === 'false') {
      resolve(false);
      return;
    }
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      resolve(false);
      return;
    }
    const host = parsed.hostname || '127.0.0.1';
    const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
    const socket = net.createConnection({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function killProcessTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
      setTimeout(() => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          try {
            child.kill('SIGKILL');
          } catch {
            // already exited
          }
        }
      }, 2000).unref();
    }
  } catch {
    // ignore cleanup errors
  }
}

function runCommandWithTimeout(
  cmd,
  args,
  { cwd, timeoutMs, env, shell = false, stdinText = null, windowsVerbatimArguments = false }
) {
  return new Promise((resolve) => {
    const start = Date.now();
    let timedOut = false;
    let stdout = '';
    let stderr = '';

    const child = spawn(cmd, args, {
      cwd,
      env,
      shell,
      windowsVerbatimArguments,
      detached: process.platform !== 'win32',
      stdio: [stdinText !== null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });

    if (stdinText !== null && child.stdin) {
      // The child may exit before consuming stdin (e.g. bad flag); ignore EPIPE instead of crashing.
      child.stdin.on('error', () => {});
      child.stdin.end(stdinText, 'utf8');
    }

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        exitCode: 1,
        timedOut,
        durationMs: Date.now() - start,
        stdout,
        stderr: `${stderr}\n${err.message}`.trim(),
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        exitCode: typeof code === 'number' ? code : 1,
        timedOut,
        durationMs: Date.now() - start,
        stdout,
        stderr,
      });
    });
  });
}

function mergeUsage(acc, usage) {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) return acc;
  const out = acc && typeof acc === 'object' ? acc : {};
  for (const [key, value] of Object.entries(usage)) {
    if (typeof value === 'number') {
      out[key] = (typeof out[key] === 'number' ? out[key] : 0) + value;
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = mergeUsage(out[key], value);
    }
  }
  return out;
}

function parseOpenCodeOutput(rawStdout) {
  const lines = rawStdout.split(/\r?\n/).filter((l) => l.trim().length > 0);
  let sessionId = null;
  const textParts = [];
  const errorMessages = [];
  const plainLines = [];
  // Step-finish usage keyed by step/message id so repeated events for the same step are not double-counted.
  const stepUsage = new Map();
  let fallbackUsage = null;
  let parsedJsonEvents = 0;

  for (const line of lines) {
    let evt;
    try {
      evt = JSON.parse(line);
    } catch {
      // Non-JSON line (plain text fallback)
      plainLines.push(line);
      continue;
    }
    if (!evt || typeof evt !== 'object') {
      plainLines.push(line);
      continue;
    }
    parsedJsonEvents += 1;

    if (!sessionId) {
      sessionId =
        evt.sessionID ||
        evt.sessionId ||
        evt.session_id ||
        evt.part?.sessionID ||
        evt.properties?.sessionID ||
        null;
    }

    if (evt.type === 'text' && typeof evt.part?.text === 'string') {
      textParts.push(evt.part.text);
    } else if (evt.type === 'message' && typeof evt.content === 'string') {
      textParts.push(evt.content);
    } else if (typeof evt.text === 'string' && evt.type !== 'reasoning') {
      textParts.push(evt.text);
    }

    if (evt.type === 'error') {
      const message =
        typeof evt.error === 'string' ? evt.error : typeof evt.error?.message === 'string' ? evt.error.message : '';
      if (message) errorMessages.push(message);
    }

    // Token usage is reported per step; sum unique steps instead of keeping only the last one,
    // and deduplicate by step id to avoid double-counting repeated or summary events.
    const usage = evt.part?.tokens || evt.tokens || evt.usage;
    if (usage && typeof usage === 'object') {
      const isStepFinish = evt.type === 'step_finish' || evt.part?.type === 'step-finish';
      if (isStepFinish) {
        const key =
          evt.part?.id || evt.id || evt.part?.messageID || evt.messageID || `step-${stepUsage.size}`;
        stepUsage.set(String(key), usage);
      } else if (!fallbackUsage && !isStepFinish) {
        // Non-step events may carry the same usage; keep only a fallback in case no step_finish exists.
        fallbackUsage = usage;
      }
    }
  }

  let tokenUsage = null;
  if (stepUsage.size > 0) {
    for (const usage of stepUsage.values()) {
      tokenUsage = mergeUsage(tokenUsage, usage);
    }
  } else if (fallbackUsage) {
    tokenUsage = mergeUsage(null, fallbackUsage);
  }

  const summaryParts = [...textParts, ...errorMessages].map((s) => s.trim()).filter(Boolean);
  let summary = '';
  if (summaryParts.length > 0) {
    summary = summaryParts.join('\n');
  } else if (plainLines.length > 0) {
    summary = plainLines.join('\n').trim();
  } else if (parsedJsonEvents === 0) {
    summary = rawStdout.trim();
  }

  if (summary.length > MAX_SUMMARY_CHARS) {
    summary = `...[truncated, see log_file]...\n${summary.slice(-MAX_SUMMARY_CHARS)}`;
  }

  return { sessionId, summary, tokenUsage };
}

function getGitChanges(cwd) {
  const statusRes = spawnSync('git', ['status', '--porcelain'], {
    cwd,
    encoding: 'utf8',
  });
  if (statusRes.status !== 0) {
    return { changedFiles: [], diffStat: '' };
  }
  const changedFiles = statusRes.stdout
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);

  // Compare against HEAD so staged and unstaged tracked changes are both included.
  let diffRes = spawnSync('git', ['diff', 'HEAD', '--stat'], {
    cwd,
    encoding: 'utf8',
  });
  if (diffRes.status !== 0) {
    // Repository may have no commits yet (unborn HEAD).
    diffRes = spawnSync('git', ['diff', '--stat'], { cwd, encoding: 'utf8' });
  }
  const diffStat = (diffRes.stdout || '').trim();
  return { changedFiles, diffStat };
}

function tailLines(text, maxLines) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length <= maxLines) return lines.join('\n');
  return lines.slice(-maxLines).join('\n');
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.log(JSON.stringify({ ok: false, status: 'error', error: err.message }, null, 2));
    process.exit(2);
  }

  const failCli = (message) => {
    console.log(JSON.stringify({ ok: false, status: 'error', error: message }, null, 2));
    process.exit(2);
  };

  if (!ALLOWED_AGENTS.has(opts.agent)) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          status: 'error',
          error: `Invalid --agent "${opts.agent}". Allowed: ${Array.from(ALLOWED_AGENTS).join(', ')}`,
        },
        null,
        2
      )
    );
    process.exit(2);
  }

  if (opts.tier && opts.tier !== 'fast' && opts.tier !== 'reasoning') {
    failCli(`Invalid --tier "${opts.tier}". Allowed: fast, reasoning`);
  }
  if (opts.timeoutExplicit && (!Number.isFinite(opts.timeoutSec) || opts.timeoutSec <= 0)) {
    failCli(`Invalid --timeout "${opts.timeoutSec}". Expected a positive number of seconds.`);
  }
  const warnings = [];
  let resolvedModel;
  let resolvedVariant;
  try {
    ({ model: resolvedModel, variant: resolvedVariant } = resolveModelAndVariant(opts, warnings));
  } catch (err) {
    failCli(err.message);
  }
  const effectiveTimeoutSec = resolveTimeoutSec(opts, resolvedVariant);
  if (!fs.existsSync(opts.cwd) || !fs.statSync(opts.cwd).isDirectory()) {
    failCli(`Working directory not found: ${opts.cwd}`);
  }

  let promptText = opts.prompt;
  if (opts.promptFile) {
    const absPromptFile = path.resolve(opts.promptFile);
    if (!fs.existsSync(absPromptFile) || !fs.statSync(absPromptFile).isFile()) {
      failCli(`Prompt file not found: ${absPromptFile}`);
    }
    try {
      promptText = fs.readFileSync(absPromptFile, 'utf8');
    } catch (err) {
      failCli(`Failed to read prompt file ${absPromptFile}: ${err.message}`);
    }
  }

  if (!promptText || !promptText.trim()) {
    failCli('Provide either --prompt or --prompt-file');
  }

  const serverReachable = await checkTcpReachable(opts.attach);
  const { cmd: ocBin, useShell } = resolveOpenCodeBin();

  const ocArgs = ['run', '--format', 'json', '--agent', opts.agent];
  if (serverReachable) {
    // OpenCode V2 uses --server for explicit server attachment (V1 used --attach).
    ocArgs.push(SERVER_FLAG, opts.attach);
  }
  if (opts.session) {
    ocArgs.push('--session', opts.session);
  } else if (opts.continueSession) {
    ocArgs.push('--continue');
  }
  // OpenCode V2 binds thinking depth via <provider>/<model>#<variant> on --model (never pass deprecated --variant).
  ocArgs.push('--model', resolvedModel);

  // On Windows .cmd shims, pipe prompt via stdin to avoid cmd.exe quoting issues;
  // on direct binaries (macOS/Linux/win .exe), pass as positional argument.
  const passViaStdin = useShell;
  if (!passViaStdin) {
    ocArgs.push(promptText);
  }

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          status: 'dry_run',
          agent: opts.agent,
          cwd: opts.cwd,
          attached: serverReachable,
          attach_url: serverReachable ? opts.attach : null,
          model: resolvedModel,
          variant: resolvedVariant,
          timeout_sec: effectiveTimeoutSec,
          verify: opts.verify || null,
          warnings,
          command_preview: [ocBin, ...(passViaStdin ? ocArgs : ocArgs.slice(0, -1)), '<prompt>'],
        },
        null,
        2
      )
    );
    process.exit(0);
  }

  const logDir = path.join(opts.cwd, '.opencode-logs');
  fs.mkdirSync(logDir, { recursive: true });
  // Self-ignoring logs directory: prevents worktree `git add -A` from committing raw logs.
  const logGitignore = path.join(logDir, '.gitignore');
  if (!fs.existsSync(logGitignore)) {
    try {
      fs.writeFileSync(logGitignore, '*\n', 'utf8');
    } catch {
      // best effort only
    }
  }
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${opts.agent}-${crypto
    .randomBytes(3)
    .toString('hex')}`;
  const logFile = path.join(logDir, `${runId}.log`);

  // On Windows .cmd/.bat shims, invoke cmd.exe explicitly with a quoted command line.
  // (shell:true joins args without quoting and breaks paths containing spaces.)
  let spawnCmd = ocBin;
  let spawnArgs = ocArgs;
  let spawnShell = useShell;
  let spawnVerbatim = false;
  if (useShell && process.platform === 'win32') {
    // cmd.exe does not follow MSVC backslash-escaping rules, so reject metacharacters in arguments
    // instead of trying to escape them. (The prompt itself is passed via stdin, never through cmd.exe.)
    const unsafe = ocArgs.find((arg) => /["%&|<>^\r\n]/.test(arg));
    if (unsafe !== undefined) {
      failCli(
        `Refusing to pass argument through cmd.exe because it contains shell metacharacters: ${JSON.stringify(unsafe)}. ` +
          'Set OPENCODE_PASSWORD for auth and use simple values for --session/--model/--server.'
      );
    }
    const commandLine = [ocBin, ...ocArgs].map(quoteCmdArg).join(' ');
    spawnCmd = process.env.ComSpec || 'cmd.exe';
    spawnArgs = ['/d', '/s', '/c', `"${commandLine}"`];
    spawnShell = false;
    spawnVerbatim = true;
  }

  const ocResult = await runCommandWithTimeout(spawnCmd, spawnArgs, {
    cwd: opts.cwd,
    timeoutMs: effectiveTimeoutSec * 1000,
    env: process.env,
    shell: spawnShell,
    windowsVerbatimArguments: spawnVerbatim,
    stdinText: passViaStdin ? promptText : null,
  });

  const parsed = parseOpenCodeOutput(ocResult.stdout);

  let verifyResult = null;
  if (opts.verify && !ocResult.timedOut && ocResult.exitCode === 0) {
    const vRun = await runCommandWithTimeout(opts.verify, [], {
      cwd: opts.cwd,
      timeoutMs: Math.min(effectiveTimeoutSec * 1000, 180_000),
      env: process.env,
      shell: true,
    });
    const combinedVerify = [vRun.stdout, vRun.stderr].filter(Boolean).join('\n');
    verifyResult = {
      cmd: opts.verify,
      exit_code: vRun.timedOut ? 124 : vRun.exitCode,
      timed_out: vRun.timedOut,
      duration_ms: vRun.durationMs,
      tail: vRun.exitCode === 0 && !vRun.timedOut ? 'PASS' : tailLines(combinedVerify, MAX_VERIFY_TAIL_LINES),
      raw: combinedVerify,
    };
  }

  const fullLog = [
    `=== RUN ID: ${runId} ===`,
    `AGENT: ${opts.agent}`,
    `CWD: ${opts.cwd}`,
    `ATTACHED: ${serverReachable} (${opts.attach})`,
    `MODEL: ${resolvedModel}`,
    `VARIANT: ${resolvedVariant}`,
    `TIMEOUT_SEC: ${effectiveTimeoutSec}`,
    `EXIT_CODE: ${ocResult.exitCode} (TIMED_OUT: ${ocResult.timedOut})`,
    `DURATION_MS: ${ocResult.durationMs}`,
    `\n=== PROMPT ===\n${promptText}`,
    `\n=== OPENCODE STDOUT ===\n${ocResult.stdout}`,
    `\n=== OPENCODE STDERR ===\n${ocResult.stderr}`,
    verifyResult ? `\n=== VERIFY (${verifyResult.cmd}) EXIT=${verifyResult.exit_code} ===\n${verifyResult.raw}` : '',
  ].join('\n');
  fs.writeFileSync(logFile, fullLog, 'utf8');

  const { changedFiles, diffStat } = getGitChanges(opts.cwd);

  let status = 'success';
  if (ocResult.timedOut) {
    status = 'timeout';
  } else if (ocResult.exitCode !== 0) {
    status = 'error';
  } else if (verifyResult && (verifyResult.exit_code !== 0 || verifyResult.timed_out)) {
    status = 'verify_failed';
  }

  const output = {
    ok: status === 'success',
    status,
    agent: opts.agent,
    session_id: parsed.sessionId,
    attached: serverReachable,
    model: resolvedModel,
    variant: resolvedVariant,
    duration_ms: ocResult.durationMs,
    changed_files: changedFiles,
    diff_stat: diffStat || '(no tracked changes)',
    warnings,
    verify: verifyResult
      ? {
          cmd: verifyResult.cmd,
          exit_code: verifyResult.exit_code,
          timed_out: verifyResult.timed_out,
          tail: verifyResult.tail,
        }
      : null,
    usage: parsed.tokenUsage,
    summary:
      parsed.summary ||
      (ocResult.stderr ? tailLines(ocResult.stderr, 20) : '(no summary returned; check log_file)'),
    log_file: path.relative(opts.cwd, logFile),
  };

  console.log(JSON.stringify(output, null, 2));
  process.exit(output.ok ? 0 : 1);
}

main().catch((err) => {
  console.log(
    JSON.stringify({ ok: false, status: 'error', error: err && err.message ? err.message : String(err) }, null, 2)
  );
  process.exit(1);
});

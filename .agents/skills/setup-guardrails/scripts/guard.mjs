#!/usr/bin/env node
// Agent guard: a Claude Code PreToolUse hook for Bash, Read, Edit and Write.
// Reads the hook JSON on stdin. Exit 0 allows the call; exit 2 blocks it and
// the reason on stderr goes back to the agent. Patterns live in
// guard.config.json next to this file so a repo can tune them.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ADVICE = 'Fix the root cause, or ask the human.';

export function loadConfig(file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guard.config.json')) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Paths are compared as forward-slash, lower-case strings so Windows and
// POSIX inputs behave the same on any host.
function normalize(p) {
  let s = p.replace(/\\/g, '/');
  if (/^[a-zA-Z]:/.test(s)) s = s[0].toLowerCase() + s.slice(1);
  return path.posix.normalize(s).replace(/\/+$/, '') || '/';
}

function isAbsolute(p) {
  return /^(?:[a-zA-Z]:)?[\\/]/.test(p);
}

function resolveFrom(base, p) {
  return normalize(isAbsolute(p) ? p : `${normalize(base)}/${p}`);
}

function isInside(child, parent) {
  const c = child.toLowerCase();
  const pr = parent.toLowerCase();
  return c === pr || c.startsWith(`${pr}/`);
}

function relativeToRoot(root, file) {
  const abs = resolveFrom(root, file);
  const r = normalize(root);
  return isInside(abs, r) ? abs.slice(r.length).replace(/^\//, '') : null;
}

function globToRegExp(glob) {
  const body = glob
    .split('**')
    .map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]'))
    .join('.*');
  return new RegExp(`^${body.replace(/^\.\*\//, '(?:.*/)?')}$`, 'i');
}

function executableName(token) {
  return (token || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/\.(?:exe|cmd|bat)$/i, '')
    .toLowerCase();
}

function advanceCwd(cwd, dir) {
  if (!dir) return cwd;
  if (!cwd || /[$~`%]/.test(cwd) || /[$~`%]/.test(dir)) return '$';
  return resolveFrom(cwd, dir);
}

function psSwitch(word) {
  const lower = word.toLowerCase();
  if (!lower.startsWith('-') || lower.startsWith('--')) return null;
  const colon = lower.indexOf(':');
  const name = colon === -1 ? lower : lower.slice(0, colon);
  if (name.length < 2) return null;
  const raw = colon === -1 ? null : lower.slice(colon + 1);
  // Fail closed on dynamic values (`:$var`); only explicit false literals turn a switch off.
  const enabled = raw === null || (raw !== '$false' && raw !== 'false' && raw !== '0');
  return { name, enabled, hasColon: colon !== -1 };
}

const PS_RM_PARAMS = ['-recurse', '-force', '-path', '-literalpath', '-confirm', '-whatif', '-filter', '-include', '-exclude'];

function isPsRmFlag(word) {
  const sw = psSwitch(word);
  if (!sw) return false;
  return sw.hasColon || (sw.name.length > 2 && PS_RM_PARAMS.some((p) => p.startsWith(sw.name)));
}

// Value-taking options on checkout/switch/restore/reset so attached values
// (`-bfeature`, `-cfeature`) are not misread as `-f` and separate values are
// not misread as path operands.
const GIT_SUB_SHORT_ARG = new Set(['b', 'B', 'c', 'C', 's', 'U']);
const GIT_SUB_LONG_ARG = new Set(['--orphan', '--conflict', '--pathspec-from-file', '--create', '--force-create', '--source']);

function parseGitSubArgs(args) {
  const shorts = new Set();
  const longs = [];
  const beforeSep = [];
  const afterSep = [];
  let hasSep = false;
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (hasSep) {
      afterSep.push(arg);
      continue;
    }
    if (arg === '--') {
      hasSep = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const name = arg.toLowerCase().split('=')[0];
      longs.push(name);
      if (!arg.includes('=') && GIT_SUB_LONG_ARG.has(name)) i += 1;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      for (let j = 1; j < arg.length; j += 1) {
        const ch = arg[j];
        shorts.add(ch);
        if (GIT_SUB_SHORT_ARG.has(ch)) {
          if (j === arg.length - 1) i += 1;
          break;
        }
      }
      continue;
    }
    beforeSep.push(arg);
  }
  return { shorts, longs, beforeSep, afterSep, hasSep };
}

// Separate Git pathspec magic (`:/`, `:/*`, `:(top,glob)**`, `::*`) from the
// pattern before checking whether the remaining path selects the whole tree.
function splitPathspec(token) {
  const slash = token.replace(/\\/g, '/');
  if (!slash.startsWith(':')) return { hasMagic: false, pattern: slash };
  const match = /^:(?:\([^)]*\)|[!/^?]*:|[!/^?]+)/.exec(slash);
  if (!match) return { hasMagic: false, pattern: slash };
  return { hasMagic: true, pattern: slash.slice(match[0].length).replace(/^\/+/, '') };
}

function isWholeTreePath(token) {
  const { pattern } = splitPathspec(token);
  let normalized = pattern ? path.posix.normalize(pattern) : '.';
  if (normalized === './' || normalized === '' || normalized === '/') normalized = '.';
  if (normalized === '.') return true;
  // `*`, `**`, and `*?` each match every file name. A run of only those segments
  // (`**/*`, `*/*`, `:(glob)**/*`) still selects the whole tree; `src/*` does not.
  const parts = normalized.split('/').filter((part) => part !== '' && part !== '.');
  return parts.length > 0 && parts.every((part) => part.includes('*') && /^[*?]+$/.test(part));
}

function isParentWalk(token) {
  const { pattern } = splitPathspec(token);
  const normalized = path.posix.normalize(pattern || '.');
  return normalized === '..' || (normalized.startsWith('../') && normalized.split('/').every((p) => p === '..'));
}

// Bare names like `release/v1.2` or `src/a.ts` are valid branch names, so
// `git checkout -f <name>` can switch branches and wipe dirty files. Without
// `--`, only an explicit `./` or `../` subpath is unambiguously a file path.
function isUnambiguousNarrowPath(token) {
  if (isWholeTreePath(token) || isParentWalk(token)) return false;
  const slash = token.replace(/\\/g, '/');
  return slash.startsWith('./') || slash.startsWith('../');
}

function longPrefix(longs, full) {
  return longs.some((name) => name.length >= 3 && full.startsWith(name));
}

// Forms the config regexes miss: quotes (the tokenizer already removed them),
// `src/../.`, pathspec magic, globs, option prefixes, and `switch`/`checkout -f`.
function gitWorktreeDiscard(git, { incompleteContinuation = false } = {}) {
  if (!git) return null;
  const { args } = git;
  const sub = args[0].toLowerCase();
  const { shorts, longs, beforeSep, afterSep, hasSep } = parseGitSubArgs(args);
  const ops = [...beforeSep, ...afterSep];
  if (incompleteContinuation && !hasSep && ops.length === 1 && ops[0] === '\\') return null;
  if ((sub === 'checkout' || sub === 'restore') && ops.some(isWholeTreePath)) {
    const rule = sub === 'checkout' ? 'git-checkout-all' : 'git-restore-all';
    const message = sub === 'checkout' ? 'git checkout . discards all changes' : 'git restore . discards all changes';
    return { rule, message };
  }
  if (sub === 'clean' && (shorts.has('f') || longPrefix(longs, '--force'))) {
    return { rule: 'git-clean-force', message: 'git clean -f deletes untracked files' };
  }
  if (sub === 'checkout' && (shorts.has('f') || longPrefix(longs, '--force'))) {
    const narrowed = hasSep
      ? afterSep.length > 0 && afterSep.every((op) => !isWholeTreePath(op) && !isParentWalk(op))
      : beforeSep.some(isUnambiguousNarrowPath);
    if (!narrowed) return { rule: 'git-checkout-all', message: 'git checkout -f discards local changes' };
  }
  if (sub === 'switch' && (shorts.has('f') || longPrefix(longs, '--discard-changes'))) {
    return { rule: 'git-switch-discard', message: 'git switch -f discards local changes' };
  }
  if (sub === 'reset' && longPrefix(longs, '--hard')) {
    return { rule: 'git-reset-hard', message: 'git reset --hard discards work' };
  }
  return null;
}

// Bash $'...' (ANSI-C) quoting. `start` is the first character inside the quotes.
function decodeAnsiC(command, start) {
  let text = '';
  let i = start;
  const simple = {
    a: '\u0007', b: '\b', e: '\u001b', E: '\u001b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v',
    '\\': '\\', "'": "'", '"': '"', '?': '?',
  };
  while (i < command.length && command[i] !== "'") {
    if (command[i] !== '\\') {
      text += command[i];
      i += 1;
      continue;
    }
    i += 1;
    if (i >= command.length) break;
    const ch = command[i];
    if (Object.hasOwn(simple, ch)) {
      text += simple[ch];
      i += 1;
      continue;
    }
    if (ch === 'x' || ch === 'u' || ch === 'U') {
      const max = ch === 'x' ? 2 : ch === 'u' ? 4 : 8;
      let hex = '';
      let j = i + 1;
      while (hex.length < max && j < command.length && /[0-9a-fA-F]/.test(command[j])) {
        hex += command[j];
        j += 1;
      }
      if (hex) {
        const code = parseInt(hex, 16);
        text += ch === 'x' ? String.fromCharCode(code) : (code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD');
        i = j;
      } else {
        text += ch;
        i += 1;
      }
      continue;
    }
    if (ch === 'c' && i + 1 < command.length) {
      text += String.fromCharCode(command[i + 1].toUpperCase().charCodeAt(0) & 0x1f);
      i += 2;
      continue;
    }
    if (/[0-7]/.test(ch)) {
      let oct = ch;
      let j = i + 1;
      while (oct.length < 3 && j < command.length && /[0-7]/.test(command[j])) {
        oct += command[j];
        j += 1;
      }
      text += String.fromCharCode(parseInt(oct, 8) & 0xff);
      i = j;
      continue;
    }
    text += ch;
    i += 1;
  }
  const closed = i < command.length && command[i] === "'";
  return { text, next: closed ? i + 1 : i };
}

// Minimal shell tokenizer: splits on whitespace, honours quotes, and starts a
// new segment at ; & | and newlines. Tracks whether a segment followed `\<newline>`.
function segments(command) {
  const out = [{ tokens: [], afterContinuation: false, endsWithContinuation: false }];
  let token = '';
  let quote = null;
  let hasToken = false;
  const push = () => {
    if (hasToken) out[out.length - 1].tokens.push(token);
    token = '';
    hasToken = false;
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (quote === '"' && ch === '\\' && (command[i + 1] === '"' || command[i + 1] === '\\')) {
        token += command[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        token += ch;
      }
    } else if (ch === '$' && command[i + 1] === "'") {
      const decoded = decodeAnsiC(command, i + 2);
      token += decoded.text;
      hasToken = true;
      i = decoded.next - 1;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
    } else if (/\s/.test(ch) && ch !== '\n') {
      push();
    } else if (ch === ';' || ch === '&' || ch === '|' || ch === '\n') {
      const continued = ch === '\n' && ((i > 0 && command[i - 1] === '\\') || (i > 1 && command[i - 1] === '\r' && command[i - 2] === '\\'));
      push();
      if (continued) out[out.length - 1].endsWithContinuation = true;
      if (out[out.length - 1].tokens.length) out.push({ tokens: [], afterContinuation: continued, endsWithContinuation: false });
      else out[out.length - 1].afterContinuation = continued;
    } else {
      token += ch;
      hasToken = true;
    }
  }
  push();
  return out.filter((s) => s.tokens.length);
}

const SUDO_LONG_ARGS = new Set([
  '--user', '--group', '--chdir', '--chroot', '--close-from', '--host',
  '--prompt', '--role', '--type', '--other-user', '--command-timeout',
]);
const WRAPPER_ARG_FLAGS = {
  nohup: new Set(),
  setsid: new Set(),
  nice: new Set(['-n', '--adjustment']),
  time: new Set(['-f', '--format', '-o', '--output']),
  exec: new Set(['-a']),
  stdbuf: new Set(['-i', '-o', '-e', '--input', '--output', '--error']),
  timeout: new Set(['-k', '--kill-after', '-s', '--signal']),
};

// Strips leading ENV=val assignments and command wrappers (sudo, env, nohup,
// command, nice, time, exec, stdbuf, setsid, timeout) so downstream checks see
// the underlying executable and effective working directory.
function unwrapCommand(tokens, startCwd) {
  let cwd = startCwd;
  const nested = [];
  let i = 0;
  while (i < tokens.length) {
    while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i += 1;
    if (i >= tokens.length) break;
    const cmd = executableName(tokens[i]);
    if (cmd === 'sudo') {
      i += 1;
      while (i < tokens.length && tokens[i].startsWith('-')) {
        const opt = tokens[i];
        i += 1;
        if (opt === '--') break;
        if (opt.startsWith('--')) {
          const eq = opt.indexOf('=');
          const name = eq === -1 ? opt : opt.slice(0, eq);
          if (SUDO_LONG_ARGS.has(name)) {
            const val = eq === -1 ? tokens[i++] : opt.slice(eq + 1);
            if (name === '--chdir') cwd = advanceCwd(cwd, val);
          }
        } else {
          for (let j = 1; j < opt.length; j += 1) {
            const ch = opt[j];
            if ('CcDghpRrTtUu'.includes(ch)) {
              const val = j + 1 < opt.length ? opt.slice(j + 1) : tokens[i++];
              if (ch === 'D') cwd = advanceCwd(cwd, val);
              break;
            }
          }
        }
      }
      continue;
    }
    if (cmd === 'env') {
      i += 1;
      while (i < tokens.length && tokens[i].startsWith('-')) {
        const opt = tokens[i];
        i += 1;
        if (opt === '--') break;
        if (opt.startsWith('--')) {
          const eq = opt.indexOf('=');
          const name = eq === -1 ? opt : opt.slice(0, eq);
          const value = eq === -1 ? tokens[i] : opt.slice(eq + 1);
          if (name === '--split-string' && value !== undefined) {
            nested.push({ command: value, cwd });
            if (eq === -1) i += 1;
          } else if (name === '--unset' || name === '--altpath') {
            if (eq === -1) i += 1;
          } else if (name === '--chdir') {
            cwd = advanceCwd(cwd, value);
            if (eq === -1) i += 1;
          }
        } else {
          for (let j = 1; j < opt.length; j += 1) {
            const flag = opt[j];
            if (!'uCPS'.includes(flag)) continue;
            const value = j + 1 < opt.length ? opt.slice(j + 1) : tokens[i++];
            if (flag === 'C') cwd = advanceCwd(cwd, value);
            if (flag === 'S' && value !== undefined) nested.push({ command: value, cwd });
            break;
          }
        }
      }
      continue;
    }
    if (cmd === 'command') {
      let j = i + 1;
      while (j < tokens.length && tokens[j].startsWith('-')) {
        const opt = tokens[j];
        j += 1;
        if (opt === '--') break;
        if (!opt.startsWith('--') && (opt.includes('v') || opt.includes('V'))) {
          return { tokens: [], cwd, nested };
        }
      }
      i = j;
      continue;
    }
    if (Object.hasOwn(WRAPPER_ARG_FLAGS, cmd)) {
      const takesArg = WRAPPER_ARG_FLAGS[cmd];
      i += 1;
      while (i < tokens.length && tokens[i].startsWith('-')) {
        const opt = tokens[i++];
        if (opt === '--') break;
        if (takesArg.has(opt)) i += 1;
      }
      if (cmd === 'timeout' && i < tokens.length) i += 1;
      continue;
    }
    break;
  }
  return { tokens: tokens.slice(i), cwd, nested };
}

const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'mksh']);
const PWSH_TAKES_ARG = new Set([
  '-executionpolicy', '-ep', '-windowstyle', '-w', '-inputformat', '-outputformat', '-configurationname',
]);

function joinCommandTokens(tokens) {
  return tokens.length === 1
    ? tokens[0]
    : tokens.map((t) => (/[\s"'\\]/.test(t) ? `"${t.replace(/(["\\])/g, '\\$1')}"` : t)).join(' ');
}

function shellWrapperPayload(tokens, startCwd) {
  const cmd = executableName(tokens[0]);
  if (POSIX_SHELLS.has(cmd)) {
    let hasC = false;
    let i = 1;
    while (i < tokens.length) {
      const arg = tokens[i];
      if (arg === '--') {
        i += 1;
        break;
      }
      if (arg.startsWith('--')) {
        i += 1;
        if (arg === '--rcfile' || arg === '--init-file') i += 1;
        continue;
      }
      if ((arg.startsWith('-') || arg.startsWith('+')) && arg.length > 1) {
        if (arg.startsWith('-') && arg.includes('c')) hasC = true;
        i += 1;
        if (arg === '-o' || arg === '+o' || arg === '-O' || arg === '+O') i += 1;
        continue;
      }
      break;
    }
    return hasC && i < tokens.length ? { command: tokens[i], cwd: startCwd } : null;
  }
  if (cmd === 'pwsh' || cmd === 'powershell') {
    let cwd = startCwd;
    for (let i = 1; i < tokens.length; i += 1) {
      const low = tokens[i].toLowerCase();
      if (low === '-workingdirectory' || low === '-wd') {
        cwd = advanceCwd(cwd, tokens[++i]);
      } else if (PWSH_TAKES_ARG.has(low)) {
        i += 1;
      } else if (low === '-c' || (low.startsWith('-c') && '-command'.startsWith(low))) {
        const rest = tokens.slice(i + 1);
        return rest.length ? { command: joinCommandTokens(rest), cwd } : null;
      }
    }
    return null;
  }
  if (cmd === 'cmd') {
    for (let i = 1; i < tokens.length; i += 1) {
      const low = tokens[i].toLowerCase();
      if (low === '/c' || low === '/k') {
        const rest = tokens.slice(i + 1);
        return rest.length ? { command: joinCommandTokens(rest), cwd: startCwd } : null;
      }
    }
    return null;
  }
  if (cmd === 'eval') {
    const start = tokens[1] === '--' ? 2 : 1;
    const rest = tokens.slice(start);
    return rest.length ? { command: joinCommandTokens(rest), cwd: startCwd } : null;
  }
  return null;
}

function deletionTargets(tokens, { incompleteContinuation = false } = {}) {
  const cmd = executableName(tokens[0]);
  if (cmd === 'rm' && !tokens.slice(1).some(isPsRmFlag)) {
    const flags = [];
    const targets = [];
    let afterDashDash = false;
    for (let i = 1; i < tokens.length; i += 1) {
      const w = tokens[i];
      if (!afterDashDash && w === '--') {
        afterDashDash = true;
        continue;
      }
      if (!afterDashDash && w.startsWith('-') && w.length > 1) flags.push(w);
      else targets.push(w);
    }
    const short = flags.filter((f) => !f.startsWith('--')).join('');
    const recursive = /[rR]/.test(short) || flags.includes('--recursive');
    const force = /f/.test(short) || flags.includes('--force');
    if (recursive && force) {
      if (incompleteContinuation && targets.length === 1 && targets[0] === '\\') return null;
      return targets;
    }
  }
  if (['remove-item', 'ri', 'rm', 'del', 'rd', 'rmdir'].includes(cmd)) {
    const has = (full) => tokens.slice(1).some((w) => {
      const sw = psSwitch(w);
      return sw !== null && sw.enabled && full.startsWith(sw.name);
    });
    if (has('-recurse') && has('-force')) {
      const targets = [];
      for (let i = 1; i < tokens.length; i += 1) {
        const parameter = psSwitch(tokens[i])?.name;
        if (parameter === '-path' || parameter === '-literalpath') targets.push(tokens[(i += 1)]);
        else if (!tokens[i].startsWith('-')) targets.push(tokens[i]);
      }
      return targets;
    }
  }
  return null;
}

// A glob segment stands in for one directory name, so `..` after a wildcard still
// resolves (`node_modules/*/../../src` → `src`, `dist/*` → `dist/x`).
function concreteTarget(target) {
  return target
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => (part.includes('*') || part.includes('?') || part.includes('[') ? 'x' : part))
    .join('/');
}

// Git global options that take a separate argument when not attached with `=`.
const GIT_TAKES_ARG = new Set([
  '-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix', '--attr-source',
]);

function gitInvocation(tokens, startCwd) {
  if (executableName(tokens[0]) !== 'git') return null;
  let cwd = startCwd;
  let workTree = null;
  let i = 1;
  while (i < tokens.length && tokens[i].startsWith('-')) {
    const opt = tokens[i];
    i += 1;
    if (opt === '--') break;
    if (!opt.startsWith('--') && opt.startsWith('-C') && opt.length > 2) {
      cwd = advanceCwd(cwd, opt.slice(2));
      continue;
    }
    const eq = opt.indexOf('=');
    const name = eq === -1 ? opt : opt.slice(0, eq);
    if (GIT_TAKES_ARG.has(name)) {
      if (eq === -1 && i >= tokens.length) return null;
      const val = eq === -1 ? tokens[i++] : opt.slice(eq + 1);
      if (name === '-C') cwd = advanceCwd(cwd, val);
      else if (name === '--work-tree') workTree = advanceCwd(cwd, val);
    }
  }
  if (i >= tokens.length) return null;
  if (workTree !== null) {
    if (/[$~`%]/.test(cwd) || /[$~`%]/.test(workTree)) cwd = '$';
    else if (!isInside(normalize(cwd), workTree)) cwd = workTree;
  }
  return { args: tokens.slice(i), cwd };
}

// `git rm -rf` deletes tracked files and throws away uncommitted contents.
// The config regex blocks exact `--force`. Unique prefixes (`--forc`, `--f`)
// are the same flag. `-r` without force refuses a dirty file. `-n` / `--dry-run`
// removes nothing (unless cancelled by `--no-dry-run`). `-R` is not a git rm flag.
function gitRmForceTargets(git) {
  if (!git || git.args[0].toLowerCase() !== 'rm') return null;
  const paths = [];
  let recursive = false;
  let force = false;
  let dryRun = false;
  let fromFile = false;
  let afterDashDash = false;
  for (let i = 1; i < git.args.length; i += 1) {
    const arg = git.args[i];
    if (!afterDashDash) {
      if (arg === '--') {
        afterDashDash = true;
        continue;
      }
      if (arg.startsWith('--')) {
        const name = arg.toLowerCase().split('=')[0];
        // `--f` is `--force` (`--no-force` does not start with `--f`). `--n` is
        // ambiguous with `--no-dry-run`, so only a `--no-f...` prefix clears force.
        if (name.length >= 6 && '--no-force'.startsWith(name)) force = false;
        else if (name.length >= 3 && '--force'.startsWith(name)) force = true;
        else if (arg === '--dry-run' || arg.startsWith('--dry-run=')) dryRun = true;
        else if (arg === '--no-dry-run') dryRun = false;
        else if (arg === '--recursive' || arg.startsWith('--recursive=')) recursive = true;
        else if (arg === '--no-recursive') recursive = false;
        else if (arg === '--pathspec-from-file') {
          fromFile = true;
          i += 1;
        } else if (arg.startsWith('--pathspec-from-file=')) {
          fromFile = true;
        } else if (arg === '--no-pathspec-from-file') {
          fromFile = false;
        }
        continue;
      }
      if (arg.startsWith('-') && arg.length > 1) {
        for (const ch of arg.slice(1)) {
          if (ch === 'r') recursive = true;
          else if (ch === 'f') force = true;
          else if (ch === 'n') dryRun = true;
        }
        continue;
      }
    }
    paths.push(arg.startsWith(':') ? '' : arg);
  }
  if (!recursive || !force || dryRun) return null;
  return fromFile ? [] : paths;
}

// `git submodule update -f` checks out over local edits. `deinit -f` deletes
// the worktree. Without `-f`, git refuses when those edits exist.
function gitSubmoduleDiscards(git) {
  if (!git || git.args[0].toLowerCase() !== 'submodule') return false;
  let action = '';
  let force = false;
  for (let i = 1; i < git.args.length; i += 1) {
    const arg = git.args[i];
    if (arg === '--') break;
    if (!arg.startsWith('-')) {
      if (!action) action = arg.toLowerCase();
      continue;
    }
    if (arg === '--force' || arg.startsWith('--force=')) force = true;
    else if (arg === '--no-force') force = false;
    else if (!arg.startsWith('--') && arg.includes('f')) force = true;
  }
  return (action === 'update' || action === 'deinit') && force;
}

// `git submodule foreach` runs an arbitrary shell command at the root of each
// submodule worktree; extract that command so checkShell inspects it directly.
function gitSubmoduleForeach(git, root) {
  if (!git || git.args[0].toLowerCase() !== 'submodule') return null;
  let i = 1;
  while (i < git.args.length && git.args[i].startsWith('-') && git.args[i] !== '--') i += 1;
  if ((git.args[i] || '').toLowerCase() !== 'foreach') return null;
  i += 1;
  while (i < git.args.length) {
    const arg = git.args[i];
    if (arg === '--') {
      i += 1;
      break;
    }
    if (arg === '-q' || arg === '--quiet' || arg === '--recursive') {
      i += 1;
      continue;
    }
    break;
  }
  const rest = git.args.slice(i);
  if (rest.length === 0) return null;
  const cwd = !git.cwd || /[$~`%]/.test(git.cwd)
    ? '$'
    : isInside(normalize(git.cwd), normalize(root)) ? root : git.cwd;
  return { command: joinCommandTokens(rest), cwd };
}

function deletionAllowed(target, { root, cwd, config }) {
  // Variables and home shortcuts can't be resolved statically: block them.
  if (!target || !cwd || /[$~`%]/.test(target) || /[$~`%]/.test(cwd)) return false;
  const abs = resolveFrom(cwd, concreteTarget(target));
  const r = normalize(root);
  const tmp = normalize(os.tmpdir());
  // Source inside the project is never disposable, including when the repo
  // itself is checked out under the OS temp dir. The temp exception is only
  // for scratch paths outside that project.
  if (isInside(abs, r)) {
    if (abs.toLowerCase() === r.toLowerCase()) return false;
    return abs.slice(r.length + 1).split('/').some((part) => config.deletableDirs.includes(part));
  }
  return isInside(abs, tmp) && abs.toLowerCase() !== tmp.toLowerCase();
}

const MAX_SHELL_DEPTH = 8;

function readBalanced(command, start) {
  let depth = 1;
  let quote = null;
  for (let i = start; i < command.length; i += 1) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      continue;
    }
    if (ch === '\\' && i + 1 < command.length) {
      i += 1;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return { inner: command.slice(start, i), end: i };
    }
  }
  return null;
}

function readBacktick(command, start) {
  let inner = '';
  for (let i = start; i < command.length; i += 1) {
    if (command[i] === '\\' && i + 1 < command.length) {
      inner += command[i + 1];
      i += 1;
      continue;
    }
    if (command[i] === '`') return { inner, end: i };
    inner += command[i];
  }
  return null;
}

// $(...), backticks, and <() run as commands even when they are arguments.
// Single quotes and a backslash before the introducer suppress that.
function shellExpansions(command) {
  const found = [];
  let i = 0;
  let quote = null;
  while (i < command.length) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      i += 1;
      continue;
    }
    if (ch === '\\') {
      i += i + 1 < command.length ? 2 : 1;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null;
      } else if (ch === '$' && command[i + 1] === '(' && command[i + 2] !== '(') {
        const sub = readBalanced(command, i + 2);
        if (!sub) break;
        found.push(sub.inner);
        i = sub.end + 1;
        continue;
      } else if (ch === '`') {
        const sub = readBacktick(command, i + 1);
        if (!sub) break;
        found.push(sub.inner);
        i = sub.end + 1;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i += 1;
      continue;
    }
    if (ch === '$' && command[i + 1] === "'") {
      i += 2;
      while (i < command.length && command[i] !== "'") {
        if (command[i] === '\\') i += 1;
        i += 1;
      }
      if (i < command.length) i += 1;
      continue;
    }
    if (ch === '$' && command[i + 1] === '(' && command[i + 2] !== '(') {
      const sub = readBalanced(command, i + 2);
      if (!sub) break;
      found.push(sub.inner);
      i = sub.end + 1;
      continue;
    }
    if ((ch === '<' || ch === '>') && command[i + 1] === '(') {
      const sub = readBalanced(command, i + 2);
      if (!sub) break;
      found.push(sub.inner);
      i = sub.end + 1;
      continue;
    }
    if (ch === '`') {
      const sub = readBacktick(command, i + 1);
      if (!sub) break;
      found.push(sub.inner);
      i = sub.end + 1;
      continue;
    }
    i += 1;
  }
  return found;
}

function checkShellVariant(text, ctx, unjoined, depth) {
  if (depth > MAX_SHELL_DEPTH) {
    return { rule: 'guard-error', message: 'Nested shell command depth exceeded' };
  }
  const { config } = ctx;
  for (const rule of config.shell) {
    if (new RegExp(rule.pattern).test(text)) return { rule: rule.id, message: rule.message };
  }
  const flat = text.replace(/\s+/g, ' ');
  for (const m of config.migrationCommands) {
    if (flat.includes(m)) return { rule: 'migration', message: `Applying migrations (\`${m}\`) is a human action` };
  }
  for (const inner of shellExpansions(text)) {
    const hit = checkShell(inner, ctx, depth + 1);
    if (hit) return hit;
  }
  for (const seg of segments(text)) {
    const { tokens, cwd: segCwd, nested } = unwrapCommand(seg.tokens, ctx.cwd);
    for (const inner of nested) {
      const hit = checkShell(inner.command, { ...ctx, cwd: inner.cwd }, depth + 1);
      if (hit) return hit;
    }
    if (!tokens.length) continue;
    const cmd = executableName(tokens[0]);
    if (['cat', 'type', 'less', 'more', 'head', 'tail', 'get-content', 'gc', 'bat'].includes(cmd)) {
      if (tokens.slice(1).some((t) => isSecretFile(t, config))) {
        return { rule: 'print-env', message: 'Printing env or key files exposes secrets' };
      }
    }
    const opts = { incompleteContinuation: unjoined && !seg.afterContinuation && seg.endsWithContinuation };
    const git = gitInvocation(tokens, segCwd);
    const discard = gitWorktreeDiscard(git, opts);
    if (discard) return discard;
    const targets = deletionTargets(tokens, opts);
    if (targets && (targets.length === 0 || !targets.every((t) => deletionAllowed(t, { ...ctx, cwd: segCwd })))) {
      return { rule: 'recursive-delete', message: `Recursive force delete is only allowed in ${config.deletableDirs.join(', ')} or the OS temp dir` };
    }
    const gitTargets = gitRmForceTargets(git);
    if (gitTargets && (gitTargets.length === 0 || !gitTargets.every((t) => deletionAllowed(t, { ...ctx, cwd: git.cwd })))) {
      return { rule: 'recursive-delete', message: `Recursive force delete is only allowed in ${config.deletableDirs.join(', ')} or the OS temp dir` };
    }
    if (gitSubmoduleDiscards(git)) {
      return { rule: 'git-submodule-force', message: 'git submodule update/deinit -f discards uncommitted submodule work' };
    }
    const inner = shellWrapperPayload(tokens, segCwd) ?? gitSubmoduleForeach(git, ctx.root);
    if (inner) {
      const hit = checkShell(inner.command, { ...ctx, cwd: inner.cwd }, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function checkShell(command, ctx, depth = 0) {
  // Bash joins `\<newline>` continuations (`git reset \\\n  --hard`), while
  // PowerShell treats `\` as a literal character and starts a new command on
  // the next line (`Write-Output \\\nRemove-Item -Recurse -Force src`). Check both.
  if (depth > MAX_SHELL_DEPTH) {
    return { rule: 'guard-error', message: 'Nested shell command depth exceeded' };
  }
  const joined = command.replace(/\\\r?\n/g, '');
  const hit = checkShellVariant(joined, ctx, false, depth);
  if (hit || joined === command) return hit;
  return checkShellVariant(command, ctx, true, depth);
}

function isSecretFile(file, config) {
  const base = normalize(file).split('/').pop();
  return config.secretFiles.some((p) => new RegExp(p, 'i').test(base));
}

function addedLines(before, after) {
  const old = new Set((before || '').split(/\r?\n/));
  return (after || '').split(/\r?\n/).filter((line) => !old.has(line));
}

function checkWrite(input, toolName, { root, config }) {
  const file = input.file_path || '';
  const rel = relativeToRoot(root, file);
  if (rel !== null && config.protectedPaths.some((g) => globToRegExp(g).test(rel))) {
    return { rule: 'protected-path', message: `${rel} is a guardrail file; ask the human to change it` };
  }
  let before = '';
  let after = '';
  if (toolName === 'Write') {
    after = input.content || '';
    try {
      before = fs.readFileSync(isAbsolute(file) ? file : path.join(root, file), 'utf8');
    } catch {
      before = '';
    }
  } else {
    before = input.old_string || '';
    after = input.new_string || '';
  }
  for (const line of addedLines(before, after)) {
    for (const rule of config.suppressions) {
      if (new RegExp(rule.pattern).test(line)) {
        return { rule: `suppression:${rule.id}`, message: `${rule.message} (in ${rel ?? file})` };
      }
    }
  }
  return null;
}

export function evaluate(payload, { root, config }) {
  const toolName = payload.tool_name;
  const input = payload.tool_input || {};
  const cwd = payload.cwd || root;
  const ctx = { root, cwd, config };
  if (toolName === 'Bash') return checkShell(input.command || '', ctx);
  if (toolName === 'Read') {
    return isSecretFile(input.file_path || '', config)
      ? { rule: 'read-secret', message: 'Env and key files may hold secrets' }
      : null;
  }
  if (toolName === 'Edit' || toolName === 'Write') return checkWrite(input, toolName, ctx);
  return null;
}

function main() {
  let block;
  try {
    const payload = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    const root = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
    block = evaluate(payload, { root, config: loadConfig() });
  } catch (err) {
    block = { rule: 'guard-error', message: `guard could not evaluate this call (${err.message})` };
  }
  if (block) {
    process.stderr.write(`Blocked by guard [${block.rule}]: ${block.message}. ${ADVICE}\n`);
    process.exit(2);
  }
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();

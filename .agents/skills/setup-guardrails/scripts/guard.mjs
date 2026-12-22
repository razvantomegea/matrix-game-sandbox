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

function parseGitSubArgs(args, dynamic = []) {
  const shorts = new Set();
  const longs = [];
  const beforeSep = [];
  const afterSep = [];
  let hasSep = false;
  let dynamicOperand = false;
  const noteOperand = (index) => {
    if (dynamic[index]) dynamicOperand = true;
  };
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (hasSep) {
      afterSep.push(arg);
      noteOperand(i);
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
    noteOperand(i);
  }
  return { shorts, longs, beforeSep, afterSep, hasSep, dynamicOperand };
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

// `git -C src checkout ..` resolves `..` to the work tree and discards every
// uncommitted edit there. From the work tree itself, `..` is outside the
// repository and git refuses it, so that form stays allowed.
function resolvesToProjectRoot(token, cwd, root) {
  if (!root) return false;
  const { pattern } = splitPathspec(token);
  const spec = pattern || '.';
  if (!cwd || cwd === '$' || /[$~`%]/.test(cwd) || /[$~`%]/.test(spec)) return isParentWalk(token);
  return resolveFrom(cwd, spec).toLowerCase() === normalize(root).toLowerCase();
}

function isWholeTreeOperand(token, cwd, root) {
  return isWholeTreePath(token) || resolvesToProjectRoot(token, cwd, root);
}

// `--pathspec-from` is the shortest prefix that is not also `--pathspec-file-nul`.
// `--pathspec-f` is ambiguous and git rejects it, so it is not this option.
function pathspecFromFile(longs) {
  let on = false;
  for (const name of longs) {
    const enables = name.startsWith('--pathspec-fr') && '--pathspec-from-file'.startsWith(name);
    const disables = name.startsWith('--no-pathspec-fr') && '--no-pathspec-from-file'.startsWith(name);
    if (disables) on = false;
    else if (enables) on = true;
  }
  return on;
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

// checkout-index long options. A token matches only when exactly one name
// starts with it, which is git's unique-prefix rule. `--prefix` and `--stage`
// take a value; `--force=true` does not.
const CHECKOUT_INDEX_OPTS = [
  ['--all', 'all'],
  ['--no-all', 'no-all'],
  ['--ignore-skip-worktree-bits', 'skip'],
  ['--no-ignore-skip-worktree-bits', 'no-skip'],
  ['--force', 'force'],
  ['--no-force', 'no-force'],
  ['--quiet', 'quiet'],
  ['--no-quiet', 'no-quiet'],
  ['--no-create', 'no-create'],
  ['--create', 'create'],
  ['--index', 'index'],
  ['--no-index', 'no-index'],
  ['--stdin', 'stdin'],
  ['--no-stdin', 'no-stdin'],
  ['--temp', 'temp'],
  ['--no-temp', 'no-temp'],
  ['--prefix', 'prefix'],
  ['--no-prefix', 'no-prefix'],
  ['--stage', 'stage'],
];

function checkoutIndexOption(token) {
  const eq = token.indexOf('=');
  const name = (eq === -1 ? token : token.slice(0, eq)).toLowerCase();
  const hits = CHECKOUT_INDEX_OPTS.filter(([opt]) => opt.startsWith(name));
  if (hits.length !== 1) return null;
  const kind = hits[0][1];
  return { kind, value: eq === -1 ? undefined : token.slice(eq + 1), takesArg: kind === 'prefix' || kind === 'stage' };
}

// Git concatenates `--prefix` onto each index path. `/tmp/out/` + `src/a.ts`
// stays outside the work tree. A relative prefix can land on a tracked file
// (`./`, `src/../`, or `s` + `rc/a.ts`).
function prefixWritesOutside(prefix, root) {
  if (!prefix || !root || prefix.includes('..')) return false;
  const slash = prefix.replace(/\\/g, '/');
  if (!isAbsolute(slash)) return false;
  const rootN = normalize(root);
  if (slash.endsWith('/')) return !isInside(normalize(slash), rootN);
  if (rootN.toLowerCase().startsWith(slash.toLowerCase())) return false;
  return !isInside(normalize(slash), rootN);
}

// `git checkout-index -a -f` overwrites every tracked file under the current
// directory with the index copy. `--stdin -f` does the same for whatever list
// is on stdin (`git ls-files | git checkout-index -f --stdin`). `-a` without
// `-f` refuses existing files. `--temp` writes copies. Mixing `--all` with
// paths or `--stdin` makes git exit before it writes.
function checkoutIndexDiscards(git, root) {
  let all = false;
  let force = false;
  let stdin = false;
  let temp = false;
  let prefix;
  const paths = [];
  let afterSep = false;
  for (let i = 1; i < git.args.length; i += 1) {
    const arg = git.args[i];
    if (afterSep) {
      paths.push(arg);
      continue;
    }
    if (arg === '--') {
      afterSep = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const opt = checkoutIndexOption(arg);
      if (!opt) return false;
      if (opt.takesArg) {
        const val = opt.value !== undefined ? opt.value : git.args[i + 1];
        if (val === undefined) return false;
        if (opt.value === undefined) i += 1;
        if (opt.kind === 'prefix') prefix = val;
        continue;
      }
      if (opt.value !== undefined) return false;
      if (opt.kind === 'all') all = true;
      else if (opt.kind === 'no-all') all = false;
      else if (opt.kind === 'force') force = true;
      else if (opt.kind === 'no-force') force = false;
      else if (opt.kind === 'stdin') stdin = true;
      else if (opt.kind === 'no-stdin') stdin = false;
      else if (opt.kind === 'temp') temp = true;
      else if (opt.kind === 'no-temp') temp = false;
      else if (opt.kind === 'no-prefix') prefix = undefined;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      for (const ch of arg.slice(1)) {
        if (ch === 'a') all = true;
        else if (ch === 'f') force = true;
        else if (!'qunz'.includes(ch)) return false;
      }
      continue;
    }
    paths.push(arg);
  }
  if (!force || temp) return false;
  if (all && stdin) return false;
  if ((all || stdin) && paths.length) return false;
  if (!all && !stdin) return false;
  return !prefixWritesOutside(prefix, root);
}

// Forms the config regexes miss: quotes (the tokenizer already removed them),
// `src/../.`, pathspec magic, globs, option prefixes, and `switch`/`checkout -f`.
function gitWorktreeDiscard(git, { incompleteContinuation = false, root } = {}) {
  if (!git) return null;
  const { args } = git;
  const sub = args[0].toLowerCase();
  const { shorts, longs, beforeSep, afterSep, hasSep, dynamicOperand } = parseGitSubArgs(args, git.dynamic);
  const ops = [...beforeSep, ...afterSep];
  if (incompleteContinuation && !hasSep && ops.length === 1 && ops[0] === '\\') return null;
  if ((sub === 'checkout' || sub === 'restore') && dynamicOperand) {
    const rule = sub === 'checkout' ? 'git-checkout-all' : 'git-restore-all';
    const message = sub === 'checkout'
      ? 'dynamic checkout arguments can discard every local change'
      : 'dynamic restore paths can discard every local change';
    return { rule, message };
  }
  const whole = (op) => isWholeTreeOperand(op, git.cwd, root);
  if ((sub === 'checkout' || sub === 'restore') && (ops.some(whole) || (pathspecFromFile(longs) && ops.length === 0))) {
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
  if (sub === 'checkout-index' && checkoutIndexDiscards(git, root)) {
    return { rule: 'git-checkout-all', message: 'git checkout-index -af overwrites uncommitted work' };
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

function expansionStart(command, i) {
  if (command[i - 1] === '\\') return false;
  if (command[i] === '`') return true;
  return command[i] === '$' && command[i + 1] === '(' && command[i + 2] !== '(';
}

// End index of the substitution that starts at `i` (`$(…)`, `$((…))`, `<(…)`,
// `>(…)`, backticks), or -1 when there is none or it never closes.
function substitutionEnd(command, i) {
  const ch = command[i];
  if (command[i - 1] === '\\') return -1;
  if (ch === '`') return readBacktick(command, i + 1)?.end ?? -1;
  if ('$<>'.includes(ch) && command[i + 1] === '(') return readBalanced(command, i + 2)?.end ?? -1;
  return -1;
}

// `{rm,-rf,src}` is three words. Quoted braces are literal. A huge expansion
// fails closed so a nested list cannot hide a command or stall the hook.
function expandBraces(word, budget) {
  const m = /(?<!\$)\{([^{}]+)\}/.exec(word);
  if (!m || !m[1].includes(',')) return [word];
  const prefix = word.slice(0, m.index);
  const suffix = word.slice(m.index + m[0].length);
  const out = [];
  for (const part of m[1].split(',')) {
    budget.n += 1;
    if (budget.n > budget.max) return null;
    const next = expandBraces(prefix + part + suffix, budget);
    if (!next) return null;
    out.push(...next);
  }
  return out;
}

// Longest match first. `&>` is a redirection, not a background operator.
const REDIR_OPS = ['&>>', '&>', '<<<', '<<-', '<<', '<>', '>|', '>&', '<&', '>>', '>', '<'];

// `lead` holds the control operators between the previous segment and this one
// (`;`, `&&`, `||`, `|`, `&`, and the group marks `(` `)` `{` `}`).
function blankSegment() {
  return {
    tokens: [], dynamic: [], redirects: [], hereString: null, lead: [], raw: '',
    heredocData: false, braceOverflow: false, afterContinuation: false, endsWithContinuation: false,
  };
}

// Body of a here-document whose first line starts at `start`, or null when the
// delimiter never appears (then `<<` was not a here-document).
function readHeredoc(command, start, { delimiter, stripTabs }) {
  let at = start;
  while (at <= command.length) {
    const newline = command.indexOf('\n', at);
    const end = newline === -1 ? command.length : newline;
    let line = command.slice(at, end).replace(/\r$/, '');
    if (stripTabs) line = line.replace(/^\t+/, '');
    if (line === delimiter) return { body: command.slice(start, at), next: end };
    if (newline === -1) return null;
    at = newline + 1;
  }
  return null;
}

// Shell tokenizer: splits on whitespace, honours quotes, and starts a new
// segment at ; & | ( ) newlines and standalone { }. A substitution stays inside
// its word (shellExpansions checks its contents). Redirection targets are kept
// apart from the words. Tracks whether a segment followed `\<newline>`.
function segments(command) {
  const out = [blankSegment()];
  const last = () => out[out.length - 1];
  let token = '';
  let quote = null;
  let hasToken = false;
  let literalBraces = false;
  let tokenDynamic = false;
  let redirect = null;
  let heredocs = [];
  let lineStart = 0;
  let rawStart = 0;
  const reset = () => {
    token = '';
    hasToken = false;
    literalBraces = false;
    tokenDynamic = false;
  };
  const push = () => {
    if (hasToken && redirect) {
      if (redirect === '<<<') last().hereString = token;
      else if (redirect.startsWith('<<')) heredocs.push({ delimiter: token, stripTabs: redirect === '<<-' });
      else last().redirects.push(token);
      redirect = null;
    } else if (hasToken) {
      const words = literalBraces ? [token] : expandBraces(token, { n: 0, max: 48 });
      if (!words) last().braceOverflow = true;
      for (const word of words?.length > 1 ? words.filter(Boolean) : [token]) {
        last().tokens.push(word);
        last().dynamic.push(tokenDynamic);
      }
    }
    reset();
  };
  const boundary = (op, at, next, continued = false) => {
    push();
    redirect = null;
    if (continued) last().endsWithContinuation = true;
    if (last().tokens.length || last().braceOverflow) {
      last().raw = command.slice(rawStart, at);
      out.push(blankSegment());
    }
    last().afterContinuation = continued;
    last().lead.push(op);
    rawStart = next;
  };
  const appendSubstitution = (i) => {
    const end = substitutionEnd(command, i);
    if (end === -1) return -1;
    if (expansionStart(command, i)) tokenDynamic = true;
    token += command.slice(i, end + 1);
    hasToken = true;
    literalBraces = true;
    return end;
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      const end = quote === '"' && (ch === '$' || ch === '`') ? appendSubstitution(i) : -1;
      if (end !== -1) {
        i = end;
      } else if (quote === '"' && ch === '\\' && (command[i + 1] === '"' || command[i + 1] === '\\')) {
        token += command[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        if (ch === '{' || ch === '}') literalBraces = true;
        if (quote === '"' && expansionStart(command, i)) tokenDynamic = true;
        token += ch;
      }
      continue;
    }
    if (ch === '$' && command[i + 1] === "'") {
      const decoded = decodeAnsiC(command, i + 2);
      if (/[{}]/.test(decoded.text)) literalBraces = true;
      token += decoded.text;
      hasToken = true;
      i = decoded.next - 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (ch === '\\' && command[i + 1] && '(){}<>'.includes(command[i + 1])) {
      token += ch + command[i + 1];
      hasToken = true;
      literalBraces = true;
      i += 1;
      continue;
    }
    const end = appendSubstitution(i);
    if (end !== -1) {
      i = end;
      continue;
    }
    if (ch === '\n') {
      const continued = command[i - 1] === '\\' || (command[i - 1] === '\r' && command[i - 2] === '\\');
      boundary(';', i, i + 1, continued);
      const feedsShell = out.slice(lineStart).some((seg) => seg.tokens.some((t) => POSIX_SHELLS.has(executableName(t))));
      for (const doc of heredocs) {
        const found = readHeredoc(command, i + 1, doc);
        if (!found) break;
        for (const seg of segments(found.body)) {
          out.splice(-1, 0, { ...seg, lead: seg.lead.length ? seg.lead : [';'], heredocData: !feedsShell });
        }
        i = found.next;
        rawStart = i + 1;
      }
      heredocs = [];
      lineStart = out.length - 1;
      continue;
    }
    if (/\s/.test(ch)) {
      push();
      continue;
    }
    const redir = REDIR_OPS.find((op) => command.startsWith(op, i));
    if (redir) {
      if (/^\d+$/.test(token)) reset();
      else push();
      redirect = redir;
      i += redir.length - 1;
      continue;
    }
    if (';&|()'.includes(ch)) {
      const next = command[i + 1];
      const op = (ch === '&' || ch === '|') && next === ch ? ch + ch : ch;
      const width = ch === '|' && next === '&' ? 2 : op.length;
      boundary(op, i, i + width);
      i += width - 1;
      continue;
    }
    if ((ch === '{' || ch === '}') && !hasToken && /^(?:$|[\s;|&()])/.test(command.slice(i + 1, i + 2))) {
      boundary(ch, i, i + 1);
      continue;
    }
    if (expansionStart(command, i)) tokenDynamic = true;
    token += ch;
    hasToken = true;
  }
  push();
  last().raw = command.slice(rawStart);
  return out.filter((seg) => seg.tokens.length || seg.braceOverflow || seg.redirects.length);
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

const SETARCH_PERSONALITIES = new Set([
  'linux32', 'linux64', 'i386', 'i486', 'i586', 'i686', 'athlon', 'x86_64', 'uname26',
]);
const SETARCH_WRAPPERS = new Set(['setarch', ...SETARCH_PERSONALITIES]);

const FLOCK_LONG_ARG = new Set(['--timeout', '--conflict-exit-code', '--command']);
const IONICE_LONG_ARG = new Set(['--class', '--classdata', '--pid', '--pgid', '--uid']);
const CHRT_LONG_ARG = new Set(['--sched-runtime', '--sched-period', '--sched-deadline', '--pid']);
const PRLIMIT_LONG_ARG = new Set(['--pid', '--output']);
const SETPRIV_LONG_ARG = new Set([
  '--ambient-caps', '--inh-caps', '--bounding-set', '--ruid', '--euid', '--rgid', '--egid',
  '--reuid', '--regid', '--groups', '--securebits', '--pdeathsig', '--selinux-label',
  '--apparmor-profile',
]);
const UNSHARE_LONG_ARG = new Set([
  '--map-user', '--map-group', '--map-users', '--map-groups', '--propagation', '--setgroups',
  '--root', '--wd', '--setuid', '--setgid', '--monotonic',
]);
const SCRIPT_LONG_ARG = new Set([
  '--log-in', '--log-out', '--log-io', '--log-timing', '--timing', '--logging-format',
  '--command', '--echo', '--output-limit',
]);

function optionName(token) {
  const eq = token.indexOf('=');
  return eq === -1 ? token : token.slice(0, eq);
}

function takeOptionValue(tokens, index, token) {
  const eq = token.indexOf('=');
  if (eq !== -1) return { value: token.slice(eq + 1), next: index };
  if (index < tokens.length) return { value: tokens[index], next: index + 1 };
  return { value: undefined, next: index };
}

// util-linux wrappers exec a trailing command. Skip their flags so the inner
// argv is what deletion, git, and secret checks see. `-c`/`--command` payloads
// are shell strings and are returned separately.
function unwrapUtilLinux(tokens, start, cmd, cwd, nested) {
  let i = start + 1;
  let commandString = null;
  let pidMode = false;
  let dumpOnly = false;

  const skipFlags = (longArg, shortArg, onFlag) => {
    while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '-') {
      const opt = tokens[i];
      i += 1;
      if (opt === '--') break;
      if (opt.startsWith('--')) {
        const name = optionName(opt);
        if (longArg.has(name)) {
          const taken = takeOptionValue(tokens, i, opt);
          i = taken.next;
          onFlag?.(name, taken.value);
        }
        continue;
      }
      for (let j = 1; j < opt.length; j += 1) {
        const ch = opt[j];
        if (!shortArg.includes(ch)) continue;
        let value;
        if (j + 1 < opt.length) {
          value = opt.slice(j + 1).replace(/^=/, '');
          j = opt.length;
        } else if (i < tokens.length) {
          value = tokens[i];
          i += 1;
        }
        onFlag?.(`-${ch}`, value);
        break;
      }
    }
  };

  if (cmd === 'flock') {
    skipFlags(FLOCK_LONG_ARG, 'wEc', (name, value) => {
      if (name === '--command' || name === '-c') commandString = value;
    });
    if (i < tokens.length) i += 1; // lock file or fd
    if (!commandString && i < tokens.length && (tokens[i] === '-c' || tokens[i] === '--command')) {
      commandString = tokens[i + 1];
      i += 2;
    }
  } else if (cmd === 'ionice') {
    skipFlags(IONICE_LONG_ARG, 'cnpPu', (name) => {
      if (name === '--pid' || name === '--pgid' || name === '--uid' || name === '-p' || name === '-P' || name === '-u') {
        pidMode = true;
      }
    });
  } else if (cmd === 'chrt') {
    skipFlags(CHRT_LONG_ARG, 'TPD', (name) => {
      if (name === '--pid' || name === '-p') pidMode = true;
    });
    if (!pidMode && i < tokens.length) i += 1; // priority
  } else if (cmd === 'taskset') {
    skipFlags(new Set(), 'p', (name) => {
      if (name === '-p') pidMode = true;
    });
    if (!pidMode && i < tokens.length) i += 1; // mask or cpu-list
  } else if (cmd === 'prlimit') {
    skipFlags(PRLIMIT_LONG_ARG, 'po', (name) => {
      if (name === '--pid' || name === '-p') pidMode = true;
    });
    // Resource limits are attached (`--nofile=1024`, `-n1024`); a separate
    // token is the command, not the limit.
    while (i < tokens.length && tokens[i].startsWith('-') && tokens[i] !== '-') {
      const opt = tokens[i];
      if (opt === '--') {
        i += 1;
        break;
      }
      if (opt.startsWith('--') && PRLIMIT_LONG_ARG.has(optionName(opt))) break;
      i += 1;
    }
  } else if (cmd === 'setpriv') {
    skipFlags(SETPRIV_LONG_ARG, 'd', (name) => {
      if (name === '-d' || name === '--dump') dumpOnly = true;
    });
    if (tokens.slice(start + 1, i).some((t) => t === '--dump' || t === '-d')) dumpOnly = true;
  } else if (SETARCH_WRAPPERS.has(cmd)) {
    skipFlags(new Set(), '', null);
    if (cmd === 'setarch' && i < tokens.length && SETARCH_PERSONALITIES.has(tokens[i])) i += 1;
    skipFlags(new Set(), '', null);
  } else if (cmd === 'unshare') {
    skipFlags(UNSHARE_LONG_ARG, 'RwSG', (name, value) => {
      if ((name === '--wd' || name === '-w' || name === '--root' || name === '-R') && value) {
        cwd = advanceCwd(cwd, value);
      }
    });
  } else if (cmd === 'script') {
    skipFlags(SCRIPT_LONG_ARG, 'IOTBtcE', (name, value) => {
      if (name === '--command' || name === '-c') commandString = value;
    });
  } else {
    return null;
  }

  if (commandString) nested.push({ command: commandString, cwd });
  if (pidMode || dumpOnly || commandString) return { next: tokens.length, cwd };
  return { next: i, cwd };
}

// Reserved words that precede the real command (`if`, `then`, `!`, `coproc`).
// `for`, `case`, `select` and `function` take a word, not a command.
const SHELL_KEYWORDS = new Set([
  '!', 'if', 'then', 'else', 'elif', 'fi',
  'while', 'until', 'do', 'done', 'esac', 'coproc',
]);

function skipCommandPrefix(tokens, i) {
  while (i < tokens.length) {
    if (SHELL_KEYWORDS.has(tokens[i]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) {
      i += 1;
      continue;
    }
    break;
  }
  return i;
}

const SHELL_WORD_KEYWORDS = new Set(['for', 'case', 'select', 'function']);

// Strips leading ENV=val assignments, shell keywords and command wrappers (sudo, env, nohup,
// command, nice, time, exec, stdbuf, setsid, timeout, flock, ionice, chrt,
// taskset, prlimit, setpriv, setarch, unshare, script) so downstream checks see
// the underlying executable and effective working directory.
function unwrapCommand(tokens, startCwd, dynamic = null) {
  const flags = dynamic && dynamic.length === tokens.length ? dynamic : tokens.map(() => false);
  let cwd = startCwd;
  const nested = [];
  let i = 0;
  while (i < tokens.length) {
    i = skipCommandPrefix(tokens, i);
    if (i >= tokens.length) break;
    if (SHELL_WORD_KEYWORDS.has(tokens[i])) return { tokens: [], dynamic: [], cwd, nested };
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
    if (cmd === 'builtin') {
      i += 1;
      if (i < tokens.length && tokens[i] === '--') i += 1;
      continue;
    }
    if (cmd === 'command') {
      let j = i + 1;
      while (j < tokens.length && tokens[j].startsWith('-')) {
        const opt = tokens[j];
        j += 1;
        if (opt === '--') break;
        if (!opt.startsWith('--') && (opt.includes('v') || opt.includes('V'))) {
          return { tokens: [], dynamic: [], cwd, nested };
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
    const util = unwrapUtilLinux(tokens, i, cmd, cwd, nested);
    if (util) {
      i = util.next;
      cwd = util.cwd;
      continue;
    }
    break;
  }
  return { tokens: tokens.slice(i), dynamic: flags.slice(i), cwd, nested };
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

function shellWrapperPayload(tokens, startCwd, hereString = null) {
  const cmd = executableName(tokens[0]);
  if (POSIX_SHELLS.has(cmd)) {
    let hasC = false;
    let readStdin = false;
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
        if (arg.startsWith('-') && arg.includes('s')) readStdin = true;
        i += 1;
        if (arg === '-o' || arg === '+o' || arg === '-O' || arg === '+O') i += 1;
        continue;
      }
      break;
    }
    // `-c` wins: the next operand is the script, and a here-string is only stdin.
    if (hasC) return i < tokens.length ? { command: tokens[i], cwd: startCwd } : null;
    // A bare `-` ends options (`bash - file` runs file).
    if (!readStdin && tokens[i] === '-') i += 1;
    return hereString !== null && (readStdin || i >= tokens.length) ? { command: hereString, cwd: startCwd } : null;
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
    return rest.length ? { command: rest.join(' '), cwd: startCwd } : null;
  }
  return null;
}

// `trap 'cmd' SIG` runs cmd later in this shell. `-l` and `-p` only print.
// `-` and an empty action clear or ignore the signal.
function trapBody(tokens) {
  if (executableName(tokens[0]) !== 'trap') return null;
  let i = 1;
  if (i < tokens.length && tokens[i] === '--') i += 1;
  else if (i < tokens.length && /^-[lp]+$/i.test(tokens[i])) return null;
  if (i >= tokens.length) return null;
  const body = tokens[i];
  if (body === '-' || body === '') return null;
  return body;
}

// GNU rm accepts unique abbreviations (`--r` is `--recursive`, `--forc` is `--force`).
const GNU_RM_LONG = [
  '--force', '--recursive', '--dir', '--interactive', '--verbose', '--help', '--version',
  '--one-file-system', '--no-preserve-root', '--preserve-root',
];

function uniqueLongOption(name, options) {
  if (!name.startsWith('--') || name.length < 3) return null;
  const matches = options.filter((opt) => opt.startsWith(name));
  return matches.length === 1 ? matches[0] : null;
}

// Non-interactive `rm -r dir` deletes the directory without `--force`: a prompt
// happens only when stdin is a terminal. A missing path is not a directory
// (`rm -r` then errors and removes nothing). Globs and `$` can expand to one.
function mayRemoveTree(target, cwd) {
  if (!target || !cwd || /[$~`%]/.test(target) || /[$~`%]/.test(cwd)) return true;
  const slash = target.replace(/\\/g, '/');
  const concrete = concreteTarget(target);
  if (concrete !== slash) return true;
  try {
    return fs.lstatSync(resolveFrom(cwd, concrete)).isDirectory();
  } catch {
    return false;
  }
}

function deletionTargets(tokens, { incompleteContinuation = false, cwd = '' } = {}) {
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
    const longNames = flags.filter((f) => f.startsWith('--')).map((f) => f.toLowerCase().split('=')[0]);
    const recursive = /[rR]/.test(short) || longNames.some((name) => uniqueLongOption(name, GNU_RM_LONG) === '--recursive');
    const force = /f/.test(short) || longNames.some((name) => uniqueLongOption(name, GNU_RM_LONG) === '--force');
    const tree = recursive && (force || targets.some((t) => mayRemoveTree(t, cwd)));
    if (tree) {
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

function rememberAlias(aliases, assignment) {
  const eq = assignment.indexOf('=');
  if (eq <= 0) return;
  const key = assignment.slice(0, eq).toLowerCase();
  if (!key.startsWith('alias.')) return;
  const name = key.slice('alias.'.length);
  if (name) aliases.set(name, assignment.slice(eq + 1));
}

function gitInvocation(tokens, startCwd, dynamic = null) {
  if (executableName(tokens[0]) !== 'git') return null;
  const flags = dynamic && dynamic.length === tokens.length ? dynamic : tokens.map(() => false);
  let cwd = startCwd;
  let workTree = null;
  const aliases = new Map();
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
      else if (name === '-c') rememberAlias(aliases, val);
    }
  }
  if (i >= tokens.length) return null;
  if (workTree !== null) {
    if (/[$~`%]/.test(cwd) || /[$~`%]/.test(workTree)) cwd = '$';
    else if (!isInside(normalize(cwd), workTree)) cwd = workTree;
  }
  return { args: tokens.slice(i), dynamic: flags.slice(i), cwd, aliases };
}

// `git -c alias.x='checkout .' x` runs `checkout .`. Shell aliases (`!...`)
// append the remaining arguments and run from the shell. Follow a short chain
// (`alias.a=b`, `alias.b='checkout .'`) and hand the result back to checkShell.
function aliasCommand(git) {
  if (!git?.aliases?.size || !git.args?.length) return null;
  let args = git.args;
  const seen = new Set();
  for (let depth = 0; depth < 8; depth += 1) {
    const name = args[0].toLowerCase();
    if (!git.aliases.has(name) || seen.has(name)) break;
    seen.add(name);
    const body = git.aliases.get(name).trim();
    if (!body) return null;
    const rest = args.slice(1);
    if (body.startsWith('!')) {
      const script = body.slice(1);
      return rest.length ? `${script} ${joinCommandTokens(rest)}` : script;
    }
    const bodyArgs = body.split(/\s+/).filter(Boolean);
    if (!bodyArgs.length) return null;
    args = [...bodyArgs, ...rest];
  }
  if (args === git.args) return null;
  return `git ${joinCommandTokens(args)}`;
}

// Boolean options `git rm` actually parses. A token is one of them only when it
// is a unique prefix, which is the rule git uses (`--no-d` is `--no-dry-run`,
// `--d` is `--dry-run`, `--no` is ambiguous and not an option).
const GIT_RM_BOOL = [
  '--dry-run', '--quiet', '--cached', '--force', '--ignore-unmatch', '--sparse',
  '--pathspec-from-file', '--pathspec-file-nul',
];

function gitRmLong(name) {
  if (!name.startsWith('--') || name.length < 3) return null;
  const negated = name.startsWith('--no-');
  const stem = negated ? `--${name.slice(5)}` : name;
  if (stem.length < 3) return null;
  const matches = GIT_RM_BOOL.filter((opt) => opt.startsWith(stem));
  if (matches.length !== 1) return null;
  return { option: matches[0], negated };
}

// `git rm -rf` deletes tracked files and throws away uncommitted contents.
// Unique prefixes (`--forc`, `--f`) are `--force`. `-r` without force refuses a
// dirty file. `-n` / `--dry-run` removes nothing unless a later unique prefix of
// `--no-dry-run` (`--no-d`, `--no-dry`, `--no-dry-r`) turns the dry run off.
// `-R` is not a git rm flag. This git has no `--recursive` long option.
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
        const classified = gitRmLong(name);
        if (classified?.option === '--force') force = !classified.negated;
        else if (classified?.option === '--dry-run') dryRun = !classified.negated;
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

// `git worktree remove -f` deletes a dirty linked worktree. Without `-f`, git
// refuses. `--force` prefixes match; a later `--no-force` prefix clears force.
function gitWorktreeRemoveForce(git) {
  if (!git || git.args[0].toLowerCase() !== 'worktree') return false;
  let action = '';
  let force = false;
  for (let i = 1; i < git.args.length; i += 1) {
    const arg = git.args[i];
    if (arg === '--') break;
    if (!arg.startsWith('-')) {
      if (!action) action = arg.toLowerCase();
      continue;
    }
    if (arg.startsWith('--')) {
      const name = arg.toLowerCase().split('=')[0];
      if (name.length >= 6 && '--no-force'.startsWith(name)) force = false;
      else if (name.length >= 3 && '--force'.startsWith(name)) force = true;
      continue;
    }
    if (arg.includes('f')) force = true;
  }
  return action === 'remove' && force;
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

// An unquoted backslash is removed and the next character stays (`gi\t` is `git`,
// `\-fd` is `-fd`). Drive paths, UNC paths, and `.\` / `..\` keep their
// backslashes so Windows path checks still see separators.
function looksLikeWindowsPath(token) {
  return /^[A-Za-z]:\\/.test(token) || token.startsWith('\\\\') || /^\.{1,2}\\/.test(token);
}

function decodeBashEscapes(token) {
  if (!token || !token.includes('\\') || looksLikeWindowsPath(token)) return token;
  let decoded = '';
  for (let i = 0; i < token.length; i += 1) {
    if (token[i] === '\\' && i + 1 < token.length) decoded += token[++i];
    else decoded += token[i];
  }
  return decoded;
}

const SUBMODULE_ACTIONS = new Set(['update', 'deinit', 'foreach']);

// Decode command words and flags Bash would execute. Leave path operands alone
// (`dist\sub`, `C:\work\app\dist`) so a Windows delete of a build directory
// still resolves. Shell `-c` text is a nested command, decoded on the recursive check.
function decodeShellWords(tokens) {
  if (!tokens.length) return tokens;
  const out = tokens.slice();
  out[0] = decodeBashEscapes(out[0]);
  const cmd = executableName(out[0]);
  const shell = POSIX_SHELLS.has(cmd) || ['pwsh', 'powershell', 'cmd', 'eval'].includes(cmd);
  let i = 1;
  if (cmd === 'git') {
    let seenSub = false;
    let sub = '';
    let actionChecked = false;
    while (i < out.length) {
      const raw = out[i];
      const decoded = decodeBashEscapes(raw);
      if (!seenSub && (decoded.startsWith('-') || decoded === '--')) {
        out[i] = decoded;
        i += 1;
        const name = decoded.split('=')[0];
        if (decoded !== '--' && GIT_TAKES_ARG.has(name) && !decoded.includes('=')) i += 1;
        continue;
      }
      if (!seenSub) {
        out[i] = decoded;
        sub = decoded.toLowerCase();
        seenSub = true;
        i += 1;
        continue;
      }
      if (decoded.startsWith('-') || raw.startsWith('\\') || /^[\\.*?/]+$/.test(raw)) {
        out[i] = decoded;
        i += 1;
        continue;
      }
      if (!actionChecked && sub === 'submodule') {
        actionChecked = true;
        if (SUBMODULE_ACTIONS.has(decoded.toLowerCase())) out[i] = decoded;
      }
      i += 1;
    }
    return out;
  }
  while (i < out.length) {
    const raw = out[i];
    const decoded = decodeBashEscapes(raw);
    if (shell && decoded !== '--' && !decoded.startsWith('-') && !raw.startsWith('\\')) break;
    if (decoded.startsWith('-') || raw.startsWith('-') || raw.startsWith('\\') || (!shell && /^[\\.*?/]+$/.test(raw))) {
      out[i] = decoded;
    }
    i += 1;
    if (decoded === '--' && shell) break;
  }
  return out;
}

function literalStdin(tokens, newlineItems) {
  if (!tokens?.length) return null;
  const cmd = executableName(tokens[0]);
  const wordsOf = (args) => {
    const words = [];
    for (const arg of args) {
      if (/[$`]/.test(arg)) return null;
      words.push(...arg.split(/\s+/).filter(Boolean));
    }
    return words;
  };
  if (cmd === 'echo') {
    let i = 1;
    while (i < tokens.length && /^-[neE]+$/.test(tokens[i])) i += 1;
    const args = tokens.slice(i);
    if (newlineItems) {
      if (args.some((arg) => /[$`]/.test(arg) || /[\r\n]/.test(arg))) return null;
      return [args.join(' ')].filter(Boolean);
    }
    return wordsOf(args);
  }
  if (cmd !== 'printf' || tokens.length < 2) return null;
  const format = tokens[1];
  const args = tokens.slice(2);
  if (/[$`]/.test(format) || args.some((arg) => /[$`]/.test(arg))) return null;
  if (!/^(%s|\\n|\\t| )+$/.test(format)) return null;
  if (newlineItems || format.includes('\\n')) return args.flatMap((arg) => arg.split(/\s+/).filter(Boolean));
  return wordsOf(args);
}

function parseXargs(tokens) {
  if (executableName(tokens[0]) !== 'xargs') return null;
  let i = 1;
  let replace = null;
  let opaqueStdin = false;
  const takeAttached = (opt, j) => {
    const rest = opt.slice(j + 1);
    if (rest) return rest;
    if (i < tokens.length) return tokens[i++];
    return '';
  };
  while (i < tokens.length) {
    const opt = tokens[i];
    if (!opt.startsWith('-') || opt === '-') break;
    i += 1;
    if (opt === '--') break;
    if (opt.startsWith('--')) {
      const eq = opt.indexOf('=');
      const name = eq === -1 ? opt : opt.slice(0, eq);
      const inline = eq === -1 ? null : opt.slice(eq + 1);
      if (name === '--null' || name === '--arg-file' || name === '--delimiter') opaqueStdin = true;
      if (name === '--replace') replace = inline === null ? '{}' : inline;
      const needsValue = new Set(['--arg-file', '--delimiter', '--max-lines', '--max-args', '--max-procs', '--max-chars', '--process-slot-var']);
      if (needsValue.has(name) && inline === null && i < tokens.length) i += 1;
      else if (!needsValue.has(name) && name !== '--replace' && name !== '--null' && name !== '--open-tty' && name !== '--interactive' && name !== '--no-run-if-empty' && name !== '--show-limits' && name !== '--verbose' && name !== '--exit' && name !== '--help' && name !== '--version' && name !== '--eof') {
        opaqueStdin = true;
      }
      continue;
    }
    for (let j = 1; j < opt.length; j += 1) {
      const ch = opt[j];
      if (ch === '0') opaqueStdin = true;
      else if (ch === 'a' || ch === 'd') {
        opaqueStdin = true;
        takeAttached(opt, j);
        break;
      } else if (ch === 'I') {
        replace = takeAttached(opt, j);
        break;
      } else if (ch === 'i') {
        replace = opt.slice(j + 1) || '{}';
        break;
      } else if (ch === 'E' || 'LnPs'.includes(ch)) {
        takeAttached(opt, j);
        break;
      } else if (ch !== 'l' && ch !== 'e' && !'rtpxo'.includes(ch)) opaqueStdin = true;
    }
  }
  return { command: tokens.slice(i), replace, opaqueStdin };
}

function stdinCanDiscard(command) {
  if (!command.length) return false;
  const name = executableName(command[0]);
  if (name === 'rm') return true;
  if (name !== 'git') return false;
  const git = gitInvocation(command, '/');
  if (!git) return true;
  const sub = (git.args[0] || '').toLowerCase();
  return ['checkout', 'restore', 'reset', 'clean', 'rm', 'switch'].includes(sub);
}

function xargsBlock(command) {
  const name = executableName(command[0]);
  if (name === 'rm') return { rule: 'recursive-delete', message: 'xargs rm can append flags and paths that delete source' };
  const git = gitInvocation(command, '/');
  const sub = git?.args?.[0]?.toLowerCase() || '';
  if (sub === 'restore') return { rule: 'git-restore-all', message: 'xargs git restore can discard every local change' };
  if (sub === 'reset') return { rule: 'git-reset-hard', message: 'xargs git reset can append --hard and discard work' };
  if (sub === 'clean') return { rule: 'git-clean-force', message: 'xargs git clean can append -f and delete untracked files' };
  if (sub === 'switch') return { rule: 'git-switch-discard', message: 'xargs git switch can append -f and discard local changes' };
  if (sub === 'rm') return { rule: 'recursive-delete', message: 'xargs git rm can append -rf and delete tracked files' };
  return { rule: 'git-checkout-all', message: 'xargs git can append a command that discards uncommitted work' };
}

function xargsBypass(tokens, prevTokens, ctx, depth) {
  const parsed = parseXargs(tokens);
  if (!parsed || parsed.command.length === 0) return null;
  let extras = null;
  if (parsed.opaqueStdin) extras = null;
  else if (prevTokens === undefined) extras = [];
  else extras = literalStdin(prevTokens, parsed.replace !== null);
  if (extras === null) {
    const target = unwrapCommand(parsed.command, ctx.cwd).tokens;
    if (stdinCanDiscard(target)) return xargsBlock(target);
    extras = parsed.replace ? [parsed.replace] : [];
  }
  const commands = parsed.replace
    ? extras.map((item) => parsed.command.map((part) => part.split(parsed.replace).join(item)))
    : [parsed.command.concat(extras)];
  for (const cmd of commands) {
    if (!cmd.length) continue;
    const hit = checkShell(joinCommandTokens(cmd), ctx, depth + 1);
    if (hit) return hit;
  }
  return null;
}

const SHELL_CD = new Set(['cd', 'chdir', 'sl', 'pushd', 'set-location', 'push-location']);

// Directory after `cd`, `pushd` or `Set-Location`, or null when `tokens` is not
// one of them. `popd`, `cd -` and a bare `cd` make the directory unknown.
function directoryAfter(tokens, cwd) {
  const cmd = executableName(tokens[0]);
  if (cmd === 'popd' || cmd === 'pop-location') return '$';
  if (!SHELL_CD.has(cmd)) return null;
  const dashes = tokens.indexOf('--');
  const dest = dashes === -1 ? tokens.slice(1).find((t) => t === '-' || !t.startsWith('-')) : tokens[dashes + 1];
  return !dest || dest === '-' ? '$' : advanceCwd(cwd, dest);
}

const MAX_CWDS = 8;

function unionCwds(...lists) {
  const all = [...new Set(lists.flat())];
  return all.length > MAX_CWDS ? ['$'] : all;
}

// Every directory the next command may run in. `cd x && y` runs y only in x;
// after `cd x; y` the cd may have failed, so both count. Pipelines, background
// jobs and `( … )` run in subshells and do not move the shell that follows.
function cwdTracker(startCwd) {
  let state = { ok: [startCwd], fail: [], join: ';', pipeInput: [startCwd] };
  const groups = [];
  const input = () => {
    if (state.join === '&&') return state.ok;
    if (state.join === '||') return state.fail;
    if (state.join === '|' || state.join === '&') return state.pipeInput;
    return unionCwds(state.ok, state.fail);
  };
  const finish = (from, moved) => {
    const { join, ok, fail } = state;
    const piped = join === '|' ? from : [];
    state = {
      ok: unionCwds(moved, piped, join === '||' ? ok : []),
      fail: unionCwds(from, join === '&&' ? fail : []),
      join: ';',
      pipeInput: from,
    };
  };
  return {
    input,
    finish,
    operator(op) {
      if (op === '(') {
        const from = input();
        groups.push({ outer: state, from });
        state = { ok: from, fail: from, join: ';', pipeInput: from };
      } else if (op === ')') {
        const group = groups.pop();
        if (!group) return;
        state = group.outer;
        finish(group.from, group.from);
      } else if (op !== '{' && op !== '}') {
        state = { ...state, join: op };
      }
    },
  };
}

const SHELL_OUTPUT_BLOCK = {
  rule: 'shell-output',
  message: 'Shell executes generated input the guard cannot inspect',
};

// Recover stdout for a literal echo/printf. Anything dynamic stays unknown.
function literalProducerOutput(tokens, cwd) {
  const unwrapped = unwrapCommand(tokens, cwd).tokens;
  if (!unwrapped.length) return null;
  const cmd = executableName(unwrapped[0]);
  const args = unwrapped.slice(1);
  if (args.some((arg) => /[$`]/.test(arg))) return null;
  if (cmd === 'echo') {
    let i = 0;
    let newline = true;
    while (i < args.length && /^-[neE]+$/.test(args[i])) {
      if (args[i].includes('e')) return null;
      if (args[i].includes('n')) newline = false;
      i += 1;
    }
    return `${args.slice(i).join(' ')}${newline ? '\n' : ''}`;
  }
  if (cmd === 'printf') {
    const rest = args[0] === '--' ? args.slice(1) : args;
    if (rest.length === 1 && !/[%\\]/.test(rest[0])) return rest[0];
    if (rest.length === 2 && (rest[0] === '%s' || rest[0] === '%s\\n' || rest[0] === '%s\n')) {
      return rest[0] === '%s' ? rest[1] : `${rest[1]}\n`;
    }
  }
  return null;
}

function producerOutputFromScript(script, cwd) {
  const segs = segments(script);
  if (segs.length !== 1) return null;
  return literalProducerOutput(segs[0].tokens, cwd);
}

// Command substitutions strip trailing newlines before the shell parses the result.
function expandLiteralSubstitutions(raw, cwd) {
  let out = '';
  let i = 0;
  let quote = null;
  let changed = false;
  while (i < raw.length) {
    const ch = raw[i];
    if (quote === "'") {
      out += ch;
      if (ch === "'") quote = null;
      i += 1;
      continue;
    }
    if (ch === '\\' && i + 1 < raw.length) {
      out += ch + raw[i + 1];
      i += 2;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null;
        out += ch;
        i += 1;
        continue;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    } else if (ch === '$' && raw[i + 1] === "'") {
      const decoded = decodeAnsiC(raw, i + 2);
      out += raw.slice(i, decoded.next);
      i = decoded.next;
      continue;
    }
    if ((quote === '"' || quote === null) && ch === '$' && raw[i + 1] === '(' && raw[i + 2] !== '(') {
      const sub = readBalanced(raw, i + 2);
      if (!sub) return null;
      const produced = producerOutputFromScript(sub.inner, cwd);
      if (produced == null) return null;
      out += produced.replace(/\n+$/, '');
      changed = true;
      i = sub.end + 1;
      continue;
    }
    if ((quote === '"' || quote === null) && ch === '`') {
      const sub = readBacktick(raw, i + 1);
      if (!sub) return null;
      const produced = producerOutputFromScript(sub.inner, cwd);
      if (produced == null) return null;
      out += produced.replace(/\n+$/, '');
      changed = true;
      i = sub.end + 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return changed ? out : raw;
}

function shellReadsStdin(tokens, cwd) {
  const unwrapped = unwrapCommand(tokens, cwd);
  if (!unwrapped.tokens.length) return false;
  if (!POSIX_SHELLS.has(executableName(unwrapped.tokens[0]))) return false;
  if (shellWrapperPayload(unwrapped.tokens, unwrapped.cwd)) return false;
  for (let i = 1; i < unwrapped.tokens.length; i += 1) {
    const arg = unwrapped.tokens[i];
    if (arg === '--') return i === unwrapped.tokens.length - 1;
    if ((arg.startsWith('-') || arg.startsWith('+')) && arg.length > 1) {
      if (arg === '-o' || arg === '+o' || arg === '-O' || arg === '+O' || arg === '--rcfile' || arg === '--init-file') i += 1;
      continue;
    }
    return false;
  }
  return true;
}

// `bash <(…)` and `. <(…)` run the output of the substitution.
function executedProcessScript(tokens, cwd) {
  const unwrapped = unwrapCommand(tokens, cwd);
  if (!unwrapped.tokens.length) return null;
  const cmd = executableName(unwrapped.tokens[0]);
  const source = cmd === '.' || cmd === 'source';
  const shell = POSIX_SHELLS.has(cmd);
  if (!source && !shell) return null;
  if (shell && shellWrapperPayload(unwrapped.tokens, unwrapped.cwd)) return null;
  let script = null;
  for (let i = 1; i < unwrapped.tokens.length; i += 1) {
    const arg = unwrapped.tokens[i];
    if (arg === '--') {
      script = unwrapped.tokens[i + 1] || null;
      break;
    }
    if ((arg.startsWith('-') || arg.startsWith('+')) && arg.length > 1) {
      if (shell && (arg === '-o' || arg === '+o' || arg === '-O' || arg === '+O' || arg === '--rcfile' || arg === '--init-file')) i += 1;
      continue;
    }
    script = arg;
    break;
  }
  if (!script?.startsWith('<(')) return null;
  return { script: producerOutputFromScript(script.slice(2, -1), cwd) };
}

function matchTextRules(text, config) {
  for (const rule of config.shell) {
    if (new RegExp(rule.pattern).test(text)) return { rule: rule.id, message: rule.message };
  }
  const flat = text.replace(/\s+/g, ' ');
  for (const m of config.migrationCommands) {
    if (flat.includes(m)) return { rule: 'migration', message: `Applying migrations (\`${m}\`) is a human action` };
  }
  return null;
}

// Text that a shell will run although it is not spelled as a command here:
// `$(echo rm) -rf src`, `echo '…' | bash`, `bash <(echo '…')`.
function generatedScript(seg, tokens, dynamic, producer, cwd) {
  if (seg.heredocData) return null;
  if (dynamic[0]) {
    const expanded = expandLiteralSubstitutions(seg.raw, cwd);
    return { script: expanded === seg.raw ? null : expanded };
  }
  if (seg.lead.includes('|') && seg.hereString === null && shellReadsStdin(tokens, cwd)) {
    return { script: producer ? literalProducerOutput(producer, cwd) : null };
  }
  return executedProcessScript(tokens, cwd);
}

function checkSegment(seg, producer, ctx, unjoined, depth) {
  const { config } = ctx;
  const nestedCheck = (command, cwd) => checkShell(command, { ...ctx, cwd }, depth + 1);
  const unwrapped = unwrapCommand(seg.tokens, ctx.cwd, seg.dynamic);
  const { cwd: segCwd, nested, dynamic } = unwrapped;
  for (const inner of nested) {
    const hit = nestedCheck(inner.command, inner.cwd);
    if (hit) return hit;
  }
  if (!unwrapped.tokens.length) return null;
  const tokens = decodeShellWords(unwrapped.tokens);
  if (tokens.some((token, index) => token !== unwrapped.tokens[index])) {
    const hit = matchTextRules(joinCommandTokens(tokens), config);
    if (hit) return hit;
  }
  const generated = generatedScript(seg, tokens, dynamic, producer, segCwd);
  if (generated) return generated.script === null ? SHELL_OUTPUT_BLOCK : nestedCheck(generated.script, segCwd);
  const cmd = executableName(tokens[0]);
  if (['cat', 'type', 'less', 'more', 'head', 'tail', 'get-content', 'gc', 'bat'].includes(cmd)) {
    const files = [...tokens.slice(1), ...seg.redirects];
    if (files.some((t) => isSecretFile(t, config) || isSecretFile(decodeBashEscapes(t), config))) {
      return { rule: 'print-env', message: 'Printing env or key files exposes secrets' };
    }
  }
  const opts = { incompleteContinuation: unjoined && !seg.afterContinuation && seg.endsWithContinuation };
  const git = gitInvocation(tokens, segCwd, seg.heredocData ? null : dynamic);
  const discard = gitWorktreeDiscard(git, { ...opts, root: ctx.root });
  if (discard) return discard;
  const blocked = (targets, cwd) => targets && (targets.length === 0 || !targets.every((t) => deletionAllowed(t, { ...ctx, cwd })));
  if (blocked(deletionTargets(tokens, { ...opts, cwd: segCwd }), segCwd) || blocked(gitRmForceTargets(git), git?.cwd)) {
    return { rule: 'recursive-delete', message: `Recursive force delete is only allowed in ${config.deletableDirs.join(', ')} or the OS temp dir` };
  }
  if (gitSubmoduleDiscards(git)) {
    return { rule: 'git-submodule-force', message: 'git submodule update/deinit -f discards uncommitted submodule work' };
  }
  if (gitWorktreeRemoveForce(git)) {
    return { rule: 'git-worktree-force', message: 'git worktree remove -f deletes uncommitted worktree files' };
  }
  const payloads = [
    { command: aliasCommand(git), cwd: segCwd },
    { command: trapBody(tokens), cwd: segCwd },
    shellWrapperPayload(tokens, segCwd, seg.hereString) ?? gitSubmoduleForeach(git, ctx.root),
  ];
  for (const inner of payloads) {
    const hit = inner?.command ? nestedCheck(inner.command, inner.cwd) : null;
    if (hit) return hit;
  }
  return xargsBypass(tokens, seg.lead.includes('|') ? producer : undefined, { ...ctx, cwd: segCwd }, depth);
}

// A `cd` moves this shell only when nothing but assignments and the `builtin` /
// `command` keywords precede it; `sudo cd x` runs in a child process.
function segmentMove(seg, cwd) {
  const { tokens } = unwrapCommand(seg.tokens, cwd);
  if (!tokens.length) return null;
  const prefix = seg.tokens.slice(0, seg.tokens.length - tokens.length);
  const inShell = prefix.every((t) => t.startsWith('-') || SHELL_KEYWORDS.has(t) || /^[A-Za-z_]\w*=/.test(t) || ['builtin', 'command'].includes(executableName(t)));
  return inShell ? directoryAfter(decodeShellWords(tokens), cwd) : null;
}

function checkShellVariant(text, ctx, unjoined, depth) {
  const textHit = matchTextRules(text, ctx.config);
  if (textHit) return textHit;
  for (const inner of shellExpansions(text)) {
    const hit = checkShell(inner, ctx, depth + 1);
    if (hit) return hit;
  }
  const cwds = cwdTracker(ctx.cwd);
  let previous = null;
  for (const seg of segments(text)) {
    if (seg.braceOverflow) return { rule: 'guard-error', message: 'Brace expansion is too large to check' };
    seg.lead.forEach(cwds.operator);
    // Only a plain `a | b` has a single known producer; a group may print more.
    const producer = seg.lead[0] === '|' ? previous?.tokens ?? null : null;
    const from = cwds.input();
    for (const cwd of from) {
      const hit = checkSegment(seg, producer, { ...ctx, cwd }, unjoined, depth);
      if (hit) return hit;
    }
    cwds.finish(from, from.map((cwd) => segmentMove(seg, cwd) ?? cwd));
    previous = seg;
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

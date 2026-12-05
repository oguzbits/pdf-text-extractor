import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SEGMENT_SPLIT = /&&|\|\||[;|&\n]/;
const TOKEN_PATTERN = /(?:[^\s"']|"[^"]*"|'[^']*')+/g;
const WRAPPERS = new Set(['sudo', 'env', 'command', 'nohup', 'time', 'exec']);
const GIT_OPTS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
const NO_VERIFY_FLAG = /^(--no-verify|-[a-zA-Z]*n[a-zA-Z]*)$/;
const FORCE_PUSH_FLAG =
  /^(--force(-with-lease|-if-includes)?(=.*)?|--delete|--mirror|-[a-zA-Z]*[fd][a-zA-Z]*)$/;
const SECRET_FILE_PATTERN = /(^|[/=])(\.env(\.[^/]*)?|id_rsa[^/]*|[^/]+\.pem)$/;
const ENV_EXAMPLE_PATTERN = /\.env\.example$/;
const DYNAMIC_PATH_PATTERN = /[`$*?[{]/;

function tokenize(segment) {
  return (segment.match(TOKEN_PATTERN) ?? []).map((t) => t.replace(/^["']|["']$/g, ''));
}

function stripWrappers(tokens) {
  const rest = [...tokens];
  while (rest.length > 0) {
    const head = rest[0];
    if (WRAPPERS.has(path.basename(head)) || /^[A-Za-z_]\w*=/.test(head)) {
      rest.shift();
    } else {
      break;
    }
  }
  return rest;
}

function findGitSubcommand(args) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (GIT_OPTS_WITH_VALUE.has(arg)) {
      i += 1;
    } else if (!arg.startsWith('-')) {
      return { subcommand: arg, rest: args.slice(i + 1) };
    }
  }
  return { subcommand: null, rest: [] };
}

function checkGitCommand(args) {
  const { subcommand, rest } = findGitSubcommand(args);
  if (
    (subcommand === 'commit' || subcommand === 'push') &&
    rest.some((a) => NO_VERIFY_FLAG.test(a))
  ) {
    return 'Blocked: bypassing Git hooks with --no-verify/-n is forbidden.';
  }
  if (subcommand === 'push' && rest.some((a) => FORCE_PUSH_FLAG.test(a))) {
    return 'Blocked: force-pushing or deleting remote refs is forbidden.';
  }
  return null;
}

function checkRmCommand(args, projectRoot) {
  const flags = args.filter((a) => a.startsWith('-'));
  const isRecursive = flags.some(
    (f) => f === '--recursive' || (/^-[^-]/.test(f) && /[rR]/.test(f))
  );
  if (!isRecursive) return null;

  const targets = args.filter((a) => !a.startsWith('-'));
  const resolvedRoot = path.resolve(projectRoot);
  for (const rawTarget of targets) {
    if (DYNAMIC_PATH_PATTERN.test(rawTarget)) {
      return `Blocked: recursive rm on unverified dynamic/glob target "${rawTarget}".`;
    }
    const expanded =
      rawTarget === '~' || rawTarget.startsWith('~/')
        ? path.join(os.homedir(), rawTarget.slice(1))
        : rawTarget;
    const resolvedTarget = path.resolve(resolvedRoot, expanded);
    if (!resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
      return `Blocked: recursive rm target "${rawTarget}" resolves outside the repository root.`;
    }
  }
  return null;
}

function checkSecretsAccess(tokens) {
  for (const token of tokens) {
    if (SECRET_FILE_PATTERN.test(token) && !ENV_EXAMPLE_PATTERN.test(token)) {
      return `Blocked: direct command access to secret/env file "${token}" is forbidden.`;
    }
  }
  return null;
}

export function evaluateCommand(commandLine, projectRoot) {
  if (typeof commandLine !== 'string' || commandLine.trim() === '') return null;
  const segments = commandLine.split(SEGMENT_SPLIT);
  for (const segment of segments) {
    const tokens = stripWrappers(tokenize(segment));
    if (tokens.length === 0) continue;

    const secretBlock = checkSecretsAccess(tokens);
    if (secretBlock) return secretBlock;

    const cmd = path.basename(tokens[0]);
    const args = tokens.slice(1);
    if (cmd === 'git') {
      const gitBlock = checkGitCommand(args);
      if (gitBlock) return gitBlock;
    } else if (cmd === 'rm') {
      const rmBlock = checkRmCommand(args, projectRoot);
      if (rmBlock) return rmBlock;
    }
  }
  return null;
}

function main() {
  const raw = fs.readFileSync(0, 'utf8').trim();
  if (!raw) {
    process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`);
    return;
  }
  const payload = JSON.parse(raw);
  const commandLine = payload?.toolCall?.args?.CommandLine ?? '';
  const projectRoot = payload?.cwd ?? process.cwd();
  const reason = evaluateCommand(commandLine, projectRoot);

  if (reason) {
    process.stdout.write(`${JSON.stringify({ decision: 'deny', reason })}\n`);
  } else {
    process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`);
  }
}

const isEntryPoint =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntryPoint) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`guard-command failed open: ${message}\n`);
    process.stdout.write(`${JSON.stringify({ decision: 'allow' })}\n`);
  }
}

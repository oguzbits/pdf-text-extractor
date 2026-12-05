import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

const HookOutputSchema = z.object({
  decision: z.string().optional(),
  reason: z.string().optional(),
});

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const guardCommandScript = path.join(repoRoot, '.agents/hooks/guard-command.mjs');
const guardStopScript = path.join(repoRoot, '.agents/hooks/guard-stop.mjs');

const tempDirs: string[] = [];

function runCommandHook(commandLine: string, cwd = repoRoot) {
  const payload = {
    cwd,
    toolCall: { name: 'run_command', args: { CommandLine: commandLine } },
  };
  const res = spawnSync('node', [guardCommandScript], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
  });
  return HookOutputSchema.parse(JSON.parse(res.stdout));
}

function createTempRepo(checkScript: string, withCodeFile: boolean) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-extractor-hook-'));
  tempDirs.push(dir);
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'probe', scripts: { check: checkScript } })
  );
  spawnSync('git', ['init', '-q'], { cwd: dir });
  if (withCodeFile) {
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/sample.ts'), 'export const value = 1;\n');
  }
  return dir;
}

function runStopHook(
  cwd: string,
  extraPayload: Record<string, string | boolean> = {},
  env: Record<string, string> = {}
) {
  const res = spawnSync('node', [guardStopScript], {
    input: JSON.stringify({ cwd, terminationReason: 'NO_TOOL_CALL', ...extraPayload }),
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return {
    output: HookOutputSchema.parse(JSON.parse(res.stdout)),
    stderr: res.stderr,
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('guard-command PreToolUse hook', () => {
  it('blocks --no-verify on git commit and git push', () => {
    expect(runCommandHook('git commit --no-verify -m "skip"').decision).toBe('deny');
    expect(runCommandHook('git commit -nm "skip"').decision).toBe('deny');
    expect(runCommandHook('git push --no-verify').decision).toBe('deny');
  });

  it('blocks force-push and remote ref deletion', () => {
    expect(runCommandHook('git push --force origin main').decision).toBe('deny');
    expect(runCommandHook('git push -f').decision).toBe('deny');
    expect(runCommandHook('git push --force-with-lease').decision).toBe('deny');
    expect(runCommandHook('git push --delete origin main').decision).toBe('deny');
  });

  it('blocks direct access to .env and key files while allowing .env.example', () => {
    expect(runCommandHook('cat .env').decision).toBe('deny');
    expect(runCommandHook('cat .env.local').decision).toBe('deny');
    expect(runCommandHook('cat ~/.ssh/id_rsa').decision).toBe('deny');
    expect(runCommandHook('cat .env.example').decision).toBeUndefined();
  });

  it('blocks recursive rm outside the repo root but allows removing local dist/', () => {
    expect(runCommandHook('rm -rf /tmp/outside-target').decision).toBe('deny');
    expect(runCommandHook('rm -rf ../sibling').decision).toBe('deny');
    expect(runCommandHook('rm -rf dist').decision).toBeUndefined();
  });

  it('allows normal workflow commands', () => {
    expect(runCommandHook('pnpm check && pnpm test').decision).toBeUndefined();
    expect(runCommandHook('git commit -m "feat: add core"').decision).toBeUndefined();
    expect(runCommandHook('git push origin main').decision).toBeUndefined();
  });
});

describe('guard-stop Stop hook', () => {
  it('forces continuation when code changed and pnpm check fails', () => {
    const dir = createTempRepo('echo TYPE_ERROR && exit 1', true);
    const { output } = runStopHook(dir);

    expect(output.decision).toBe('continue');
    expect(output.reason).toContain('TYPE_ERROR');
  });

  it('allows stop when pnpm check passes and caches the fingerprint', () => {
    const dir = createTempRepo('echo ran >> runs.txt', true);

    expect(runStopHook(dir).output.decision).toBeUndefined();
    expect(runStopHook(dir).output.decision).toBeUndefined();
    expect(fs.readFileSync(path.join(dir, 'runs.txt'), 'utf8').trim().split('\n')).toHaveLength(1);

    fs.writeFileSync(path.join(dir, 'src/sample.ts'), 'export const value = 2;\n');
    expect(runStopHook(dir).output.decision).toBeUndefined();
    expect(fs.readFileSync(path.join(dir, 'runs.txt'), 'utf8').trim().split('\n')).toHaveLength(2);
  });

  it('does not loop when continuationActive is true', () => {
    const dir = createTempRepo('exit 1', true);
    const { output } = runStopHook(dir, { continuationActive: true });

    expect(output.decision).toBeUndefined();
  });

  it('fails open when pnpm check times out', () => {
    const dir = createTempRepo('sleep 5', true);
    const { output, stderr } = runStopHook(dir, {}, { GUARD_STOP_TIMEOUT_MS: '300' });

    expect(output.decision).toBeUndefined();
    expect(stderr).toContain('timed out');
  });
});

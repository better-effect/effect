import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { valueOp } from '@better-effect/zf-model';
import type { ExecInput, HeavyJobs } from '@better-effect/zf-ports';
import { scriptedExec } from '@better-effect/zf-testkit';
import { LEAN_PNPM_ENV, leanDeps, leanInput } from '../src/lean-pnpm.ts';

const OWNER = { runId: 'r1', runDir: '/runs/r1', slot: 'w-1', kind: 'gate' } as const;

function asked(command: string, args: readonly string[], more: Partial<ExecInput> = {}): ExecInput {
  return { command, args, timeout: 1000, ...more };
}

function jobsOf() {
  const seen: ExecInput[] = [];
  const answer = { code: 0, stdout: '', stderr: '' };
  const jobs: HeavyJobs = {
    adoptJobs: () => valueOp({ finished: 0, adopted: 0, stale: 0, ended: 0 }),
    execFor: () => (input) => {
      seen.push(input);
      return valueOp(answer);
    },
    collect: (_owner, input) => {
      seen.push(input);
      return valueOp(undefined);
    },
    running: () => [],
    keepChildren: () => undefined,
    close: () => valueOp(undefined),
  };
  return { jobs, seen };
}

describe('lean pnpm: unit tests generated from this BDD description: Given a command of the runner, When the key leanPnpm is on, Then a pnpm call that runs nx or a script gets the variable that stops the hand-over to the pinned pnpm, in its environment and in the own environment of a detached job, an install, a version read and a program that is no pnpm stay as they are, a detached job starts and is found again with the same words, and with the key off nothing changes (LPN-01 to LPN-06)', () => {
  it('[LPN-01] pnpm nx and pnpm run get the variable and keep their own variables, also with a flag before the word and with a full path (valid)', () => {
    for (const input of [
      asked('pnpm', ['nx', 'run', 'core:test'], { env: { NX_DAEMON: 'false' } }),
      asked('/opt/bin/pnpm', ['--silent', 'run', 'prepare'], { env: { NX_DAEMON: 'false' } }),
    ]) {
      expect(leanInput(input).env).toStrictEqual({ NX_DAEMON: 'false', ...LEAN_PNPM_ENV });
      expect(leanInput(input).args).toBe(input.args);
    }
  });

  it('[LPN-02] an install, a version read, a script by its bare name, a call with no word and another program stay as they are (invalid)', () => {
    for (const input of [
      asked('pnpm', ['install', '--frozen-lockfile']),
      asked('pnpm', ['--version']),
      asked('pnpm', ['--silent', 'red-scope']),
      asked('pnpm', []),
      asked('node', ['run']),
      asked('git', ['nx']),
    ]) {
      expect(leanInput(input)).toBe(input);
    }
  });

  it('[LPN-03] the own environment of a detached job gets the variable only when the command has one (valid, invalid)', () => {
    const own = asked('pnpm', ['nx', 'sync'], { ownEnv: { AI_AGENT: 'x' } });
    expect(leanInput(own).ownEnv).toStrictEqual({ AI_AGENT: 'x', ...LEAN_PNPM_ENV });
    expect(leanInput(asked('pnpm', ['nx', 'sync']))).not.toHaveProperty('ownEnv');
  });

  it('[LPN-04] with the key on the exec sends the variable (valid)', async () => {
    const exec = scriptedExec();
    await run(leanDeps(true, { exec }).exec(asked('pnpm', ['nx', 'sync'])));
    expect(exec.calls[0]?.env).toStrictEqual(LEAN_PNPM_ENV);
  });

  it('[LPN-05] a detached job starts and is found again with the same words (valid)', async () => {
    const { jobs, seen } = jobsOf();
    const lean = leanDeps(true, { exec: scriptedExec(), jobs }).jobs;
    const input = asked('pnpm', ['nx', 'sync'], { ownEnv: {} });
    await run(lean.collect(OWNER, input));
    await run(lean.execFor(OWNER)(input));
    expect(seen).toHaveLength(2);
    expect(seen[0]).toStrictEqual(seen[1]);
    expect(seen[0]?.ownEnv).toStrictEqual(LEAN_PNPM_ENV);
  });

  it('[LPN-06] with the key off the ports are the same ones (exceptional)', () => {
    const deps = { exec: scriptedExec(), ...jobsOf() };
    expect(leanDeps(false, deps)).toBe(deps);
  });
});

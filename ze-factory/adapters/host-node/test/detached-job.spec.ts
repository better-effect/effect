import { describe, expect, it } from '@rstest/core';
import type { ExecInput } from '@better-effect/zf-ports';
import { digestOf, exitOf, jobFilesOf, jobOf, jobText, spaced } from '../src/detached-job.ts';
import { sampleJob } from './support/fake-jobs-host.ts';

const INPUT: ExecInput = {
  command: 'pnpm',
  args: ['install'],
  cwd: '/tree',
  env: { A: '1', B: undefined },
  timeout: 1000,
};

describe('detached job files: unit tests generated from this BDD description: Given the text of a job file or of an exit file, When the runner reads it, Then a whole file gives the record, a file with a missing or a wrong field, another version, another id or torn text gives nothing, and the digest of a command changes with each part that changes the work and never with the time limit or with a variable that the command only inherits', () => {
  it('[DJF-01] a job that is written is read back the same, with and without its optional fields (valid)', () => {
    const plain = sampleJob();
    const full = sampleJob({ gate: 'preflight', stopping: true });
    expect(jobOf(jobText(plain), plain.id)).toStrictEqual(plain);
    expect(jobOf(jobText(full), full.id)).toStrictEqual(full);
  });

  it('[DJF-02] a job file with a wrong field, another id or another version gives nothing (invalid)', () => {
    const job = sampleJob();
    const raw = { version: 1, ...job };
    const bad: readonly Record<string, unknown>[] = [
      { version: 2 },
      { id: 'other' },
      { kind: 'job' },
      { pid: 1 },
      { pid: -5 },
      { pid: '5000' },
      { start: '' },
      { startedAt: 1.5 },
      { limitMs: null },
      { command: 'pnpm' },
      { command: [1] },
      { head: undefined },
      { digest: '' },
      { home: 7 },
      { epoch: '' },
      { slot: '' },
      { cwd: '' },
      { runId: undefined },
      { runDir: undefined },
    ];
    for (const patch of bad) {
      expect(jobOf(JSON.stringify({ ...raw, ...patch }), job.id)).toBeUndefined();
    }
    expect(jobOf(jobText({ ...job, id: '../up' }), '../up')).toBeUndefined();
  });

  it('[DJF-03] a missing, a torn and a foreign text give no job and no exit (exceptional)', () => {
    for (const text of [undefined, '', '{"code":0', 'null', '[]', '7']) {
      expect(jobOf(text, 'gate-1-800-1')).toBeUndefined();
      expect(exitOf(text)).toBeUndefined();
    }
  });

  it('[DJF-04] an exit file gives the code, the signal and the missing mark, and a wrong field gives nothing (valid, invalid)', () => {
    const exit = { code: 143, signal: 15, endedAt: 5, missing: false };
    expect(exitOf(JSON.stringify(exit))).toStrictEqual(exit);
    expect(exitOf('{"code":0,"signal":null,"endedAt":5}')).toStrictEqual({
      code: 0,
      signal: null,
      endedAt: 5,
      missing: false,
    });
    expect(exitOf('{"code":-1,"signal":null,"endedAt":5}')).toBeUndefined();
    expect(exitOf('{"code":0,"endedAt":5}')).toBeUndefined();
    expect(exitOf('{"code":0,"signal":null}')).toBeUndefined();
  });

  it('[DJF-05] the digest ignores the time limit and the order of the variables, and changes with the command, the folder, the gate, the variables and the kind of log (valid)', () => {
    const base = digestOf(INPUT);
    expect(digestOf({ ...INPUT, timeout: 5, env: { B: undefined, A: '1' } })).toBe(base);
    const others: readonly ExecInput[] = [
      { ...INPUT, command: 'npm' },
      { ...INPUT, args: ['install', '-r'] },
      { ...INPUT, cwd: '/other' },
      { ...INPUT, gate: 'preflight' },
      { ...INPUT, env: { A: '2', B: undefined } },
      { ...INPUT, env: { A: '1' } },
      { ...INPUT, logFile: '/x.log' },
    ];
    expect(new Set([base, ...others.map(digestOf)]).size).toBe(others.length + 1);
  });

  it('[DJF-07] with the own variables of the command given, the digest ignores the rest of the environment and still changes with an own variable (valid, invalid)', () => {
    const ownEnv = { NX_DAEMON: 'false' };
    const first = { ...INPUT, env: { TERM_SESSION_ID: 'one', PATH: '/a', ...ownEnv }, ownEnv };
    const second = { ...INPUT, env: { TERM_SESSION_ID: 'two', SHLVL: '2', ...ownEnv }, ownEnv };
    expect(digestOf(second)).toBe(digestOf(first));
    expect(digestOf({ ...first, ownEnv: { NX_DAEMON: 'true' } })).not.toBe(digestOf(first));
    expect(digestOf({ ...first, ownEnv: {} })).not.toBe(digestOf(first));
  });

  it('[DJF-06] the files of a job share its id, and a start time is compared with single spaces (valid)', () => {
    expect(jobFilesOf('/r/jobs', 'a')).toStrictEqual({
      job: '/r/jobs/a.job.json',
      exit: '/r/jobs/a.exit.json',
      log: '/r/jobs/a.log',
      errors: '/r/jobs/a.err.log',
    });
    expect(spaced(' Thu Dec  4 09:00:00 2026\n')).toBe('Thu Dec 4 09:00:00 2026');
  });
});

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK, run, settleSync } from '@better-effect/kernel';
import { valueOp } from '@better-effect/zf-model';
import type { ExecInput, HeavyJobs } from '@better-effect/zf-ports';
import { DETACHED_HOST } from '../src/detached-host.ts';
import { digestOf, jobOf, jobText, spaced } from '../src/detached-job.ts';
import type { DetachedJob } from '../src/detached-job.ts';
import { detachedJobs } from '../src/detached-jobs.ts';
import { execOf } from '../src/exec-of.ts';

const TEST_MS = 240_000;
const WAIT_MS = 100_000;
const POLL_MS = 20;
const DEAD_EPOCH = '999999 Thu Dec 24 09:00:00 2026';
const JOB_END = '.job.json';
const RUN_ID = 'octo/mbp/w-1@1';
const WAITS_FOR_GO =
  'echo begun; until [ -f "$1" ]; do sleep 0.05; done; echo done; echo note >&2; exit 3';

describe('detached jobs with real processes: unit tests generated from this BDD description: Given a run folder, a home folder and a work folder, When a heavy command starts detached, Then it gives the exit code and both outputs, a child that a runner left goes on alone and the next runner adopts its result, a stop now ends the whole tree, a program that does not exist is named as not installed, and a forged job file in a run folder ends no process', () => {
  let folder = '';
  let runDir = '';
  let jobsDir = '';
  let tree = '';

  const base = { PATH: process.env['PATH'], HOME: process.env['HOME'] };
  const jobsOf = (): HeavyJobs =>
    detachedJobs({
      base,
      plain: execOf(base),
      headOf: () => valueOp('abc'),
      home: path.join(folder, 'home'),
      killGrace: 2000,
    });
  const owner = () => ({ runId: RUN_ID, runDir, slot: 'w-1', kind: 'gate' }) as const;
  const shell = (script: string, ...args: readonly string[]): ExecInput => ({
    command: '/bin/sh',
    args: ['-c', script, 'child', ...args],
    cwd: tree,
    timeout: WAIT_MS,
  });
  const jobFile = (): string => {
    const read = settleSync(() => readdirSync(jobsDir));
    const name = read.kind === 'ok' ? read.value.find((each) => each.endsWith(JOB_END)) : undefined;
    return name === undefined ? '' : path.join(jobsDir, name);
  };
  const jobNow = (): DetachedJob | undefined => {
    const file = jobFile();
    return file === ''
      ? undefined
      : jobOf(readFileSync(file, 'utf8'), path.basename(file, JOB_END));
  };
  const until = async (condition: () => boolean): Promise<boolean> => {
    for (let waited = 0; waited < WAIT_MS && !condition(); waited += POLL_MS) {
      await DEFAULT_CLOCK.sleep(POLL_MS);
    }
    return condition();
  };
  const isAlive = (pid: number): boolean => settleSync(() => process.kill(pid, 0)).kind === 'ok';
  const logged = (job: DetachedJob, text: string): boolean =>
    readFileSync(path.join(jobsDir, `${job.id}.log`), 'utf8').includes(text);

  beforeAll(() => {
    tree = mkdtempSync(path.join(tmpdir(), 'ad-tree-'));
  });

  afterAll(() => {
    rmSync(tree, { recursive: true, force: true });
  });

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-jobs-'));
    runDir = path.join(folder, 'runs', RUN_ID);
    jobsDir = path.join(folder, 'home', 'jobs', RUN_ID);
    mkdirSync(runDir, { recursive: true });
    writeFileSync(path.join(runDir, 'run-id'), RUN_ID);
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it(
    '[DJR-01] a command gives its code and both outputs, and with a log file both go to that file (valid)',
    async () => {
      const script = 'echo out; echo err >&2; exit 4';
      const apart = await run(jobsOf().execFor(owner())(shell(script)));
      expect(apart).toStrictEqual({
        kind: 'ok',
        value: { code: 4, stdout: 'out\n', stderr: 'err\n' },
      });
      const logFile = path.join(folder, 'gate.log');
      const joined = await run(jobsOf().execFor(owner())({ ...shell(script), logFile }));
      expect(joined).toStrictEqual({ kind: 'ok', value: { code: 4, stdout: '', stderr: '' } });
      expect(readFileSync(logFile, 'utf8').split('\n').toSorted()).toStrictEqual([
        '',
        'err',
        'out',
      ]);
      expect(readdirSync(jobsDir)).toStrictEqual([]);
    },
    TEST_MS,
  );

  it(
    '[DJR-02] a child that a resume stop leaves goes on alone, and the next runner adopts it and gives its result (valid)',
    async () => {
      const go = path.join(folder, 'go');
      const input = shell(WAITS_FOR_GO, go);
      const first = jobsOf();
      const abort = { aborted: false };
      const cut = run(first.execFor(owner())({ ...input, abort }));
      expect(await until(() => jobNow() !== undefined)).toBe(true);
      const job = jobNow() ?? unreachable('no job file');
      expect(await until(() => logged(job, 'begun'))).toBe(true);
      first.keepChildren();
      abort.aborted = true;
      expect((await cut).kind).not.toBe('ok');
      expect(isAlive(job.pid)).toBe(true);
      const file = jobFile();
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, JSON.stringify({ ...Object(raw), epoch: DEAD_EPOCH }));
      const next = jobsOf();
      const found = await run(next.adoptJobs({ runs: [{ runId: RUN_ID, runDir }] }));
      expect(found).toStrictEqual({
        kind: 'ok',
        value: { finished: 0, adopted: 1, stale: 0, ended: 0 },
      });
      const waiting = run(next.collect(owner(), input));
      writeFileSync(go, '');
      expect(await waiting).toStrictEqual({
        kind: 'ok',
        value: { code: 3, stdout: 'begun\ndone\n', stderr: 'note\n' },
      });
      expect(jobFile()).toBe('');
      expect(next.running()).toStrictEqual([]);
      expect(await run(next.collect(owner(), input))).toStrictEqual({
        kind: 'ok',
        value: undefined,
      });
    },
    TEST_MS,
  );

  it(
    '[DJR-03] a stop now ends the whole tree of the child and removes its job file (valid)',
    async () => {
      const abort = { aborted: false };
      const running = run(
        jobsOf().execFor(owner())({ ...shell(WAITS_FOR_GO, path.join(folder, 'never')), abort }),
      );
      expect(await until(() => jobNow() !== undefined)).toBe(true);
      const job = jobNow() ?? unreachable('no job file');
      expect(await until(() => logged(job, 'begun'))).toBe(true);
      abort.aborted = true;
      expect((await running).kind).not.toBe('ok');
      expect(await until(() => !isAlive(job.pid))).toBe(true);
      expect(settleSync(() => process.kill(-job.pid, 0)).kind).not.toBe('ok');
      expect(jobFile()).toBe('');
    },
    TEST_MS,
  );

  it(
    '[DJR-04] a program that does not exist and a folder that does not exist are faults, and a time limit ends the command (invalid, exceptional)',
    async () => {
      const exec = jobsOf().execFor(owner());
      const reasonOf = async (input: ExecInput): Promise<string> => {
        const got = await run(exec(input));
        return got.kind === 'failure' ? got.error.reason : got.kind;
      };
      expect(await reasonOf({ ...shell(''), command: 'no-such-program-here' })).toBe(
        'not-installed',
      );
      expect(await reasonOf({ ...shell(''), cwd: path.join(folder, 'none') })).not.toBe('ok');
      expect(
        await reasonOf({ ...shell(WAITS_FOR_GO, path.join(folder, 'never')), timeout: 1500 }),
      ).toBe('timeout');
      expect(jobFile()).toBe('');
    },
    TEST_MS,
  );

  it(
    '[DJR-05] a forged job file and exit file in a run folder that name a live process of someone else end nobody and give no result (invalid)',
    async () => {
      const victim = spawn('/bin/sleep', ['300'], { detached: true, stdio: 'ignore' });
      try {
        const pid = victim.pid ?? unreachable('no process');
        const start = DETACHED_HOST.startOf(pid) ?? unreachable('no start time');
        const forged = path.join(runDir, 'jobs');
        const input = shell('exit 1');
        const job: DetachedJob = {
          ...owner(),
          id: 'gate-1-999999-1',
          command: [input.command, ...input.args],
          cwd: tree,
          head: 'abc',
          digest: digestOf(input),
          pid,
          start: spaced(start),
          startedAt: DEFAULT_CLOCK.now(),
          limitMs: WAIT_MS,
          home: path.join(folder, 'home'),
          epoch: DEAD_EPOCH,
        };
        mkdirSync(forged);
        writeFileSync(path.join(forged, `${job.id}${JOB_END}`), jobText(job));
        writeFileSync(
          path.join(forged, `${job.id}.exit.json`),
          '{"code":0,"signal":null,"endedAt":1,"missing":false}',
        );
        const next = jobsOf();
        for (const runs of [[], [{ runId: RUN_ID, runDir }]]) {
          expect(await run(next.adoptJobs({ runs }))).toStrictEqual({
            kind: 'ok',
            value: { finished: 0, adopted: 0, stale: 0, ended: 0 },
          });
        }
        expect(await run(next.collect(owner(), input))).toStrictEqual({
          kind: 'ok',
          value: undefined,
        });
        expect(isAlive(pid)).toBe(true);
        expect(victim.signalCode).toBeNull();
      } finally {
        victim.kill('SIGKILL');
      }
    },
    TEST_MS,
  );
});

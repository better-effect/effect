import { describe, expect, it } from '@rstest/core';
import { timeout, unreachable } from '@better-effect/core';
import { op, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { valueOp } from '@better-effect/zf-model';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput, HeavyJobs } from '@better-effect/zf-ports';
import { digestOf, jobText } from '../src/detached-job.ts';
import type { DetachedJob } from '../src/detached-job.ts';
import { detachedJobs } from '../src/detached-jobs.ts';
import {
  HOME,
  JOBS,
  NOW,
  OTHER_START,
  RUN_DIR,
  START,
  exitText,
  fakeJobsHost,
  sampleJob,
} from './support/fake-jobs-host.ts';
import type { FakeJobsHost } from './support/fake-jobs-host.ts';

const OWNER = { runId: 'r1', runDir: RUN_DIR, slot: 'w-1', kind: 'gate' } as const;
const RUNS = [{ runId: 'r1', runDir: RUN_DIR }];
const LOG = `${RUN_DIR}/logs/gate-1-preflight.log`;
const GATE: ExecInput = {
  command: 'pnpm',
  args: ['preflight'],
  cwd: '/tree',
  timeout: 60_000,
  gate: 'preflight',
  logFile: LOG,
};
const LONG_ENOUGH_MS = 6000;
const ABORT_AFTER_MS = 100;
const NEXT_PID = 901;
const KEPT_PID = 7001;
const NONE = { finished: 0, adopted: 0, stale: 0, ended: 0 };

interface Bench {
  readonly fake: FakeJobsHost;
  readonly jobs: HeavyJobs;
  readonly plain: string[];
  head: string;
}

function benchOf(): Bench {
  const fake = fakeJobsHost();
  const plain: string[] = [];
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('plain')(async () => {
      plain.push(input.command);
      return Promise.resolve({ code: 0, stdout: 'plain', stderr: '' });
    });
  const jobs = detachedJobs({
    base: {},
    plain: exec,
    headOf: () => valueOp(bench.head),
    home: HOME,
    killGrace: 300,
    host: fake.host,
  });
  const bench: Bench = { fake, jobs, plain, head: 'abc' };
  return bench;
}

function matching(over: Partial<DetachedJob> = {}): DetachedJob {
  return sampleJob({ digest: digestOf(GATE), gate: 'preflight', ...over });
}

function has(fake: FakeJobsHost, job: DetachedJob): boolean {
  return fake.files.has(`${HOME}/jobs/${job.runId}/${job.id}.job.json`);
}

function messageOf(result: Result<ExecOutput | undefined, ExecError>): string {
  return result.kind === 'failure'
    ? result.error.message
    : unreachable(`expected a failure, got ${result.kind}`);
}

async function nextStart(settle: (fake: FakeJobsHost) => void = () => undefined): Promise<Bench> {
  const old = benchOf();
  const abort = { aborted: false };
  const running = run(old.jobs.execFor(OWNER)({ ...GATE, abort }));
  await old.fake.advance(1);
  old.jobs.keepChildren();
  abort.aborted = true;
  await old.fake.advance(500);
  expect(messageOf(await running)).toBe('pnpm: left to the next runner');
  await run(old.jobs.close());
  settle(old.fake);
  old.fake.die(old.fake.host.ownPid);
  old.fake.process(NEXT_PID);
  const host = { ...old.fake.host, ownPid: NEXT_PID };
  return {
    ...old,
    jobs: detachedJobs({
      base: {},
      plain: () => unreachable('the next start runs nothing in the plain way'),
      headOf: () => valueOp(old.head),
      home: HOME,
      killGrace: 300,
      host,
    }),
  };
}

async function adopted(bench: Bench, runs = RUNS): Promise<unknown> {
  const done = await run(bench.jobs.adoptJobs({ runs }));
  return done.kind === 'ok' ? done.value : unreachable(done.kind);
}

describe('detached jobs: unit tests generated from this BDD description: Given heavy children that a runner started with a job file, a log and an exit file in the private folder of its home, When the next runner reads the job files of its live runs, Then a job with an exit file gives its result at once, a live job with the same start time is awaited within the limit of its first start, a job of another process, of another head, with no process or with a torn exit file is run again, a stop ends the children and a resume stop leaves them, an orphan of a run that is gone is ended, an exit file of a child of this runner counts only after the exit event of that child, a job file or an exit file in a run folder is never read, and a child that a resume stop kept before a late stop now took its run out of the state is ended by the next start (DJA-21), adopted when the run is still there (DJA-22) and tried again at the start after it when its start time cannot be read (DJA-23)', () => {
  it('[DJA-01] a job with an exit file gives its code at once, its log goes to the log of the asker and its files are removed (valid)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.put(job);
    bench.fake.exit(job.id, exitText(3));
    bench.fake.files.set(`${JOBS}/${job.id}.log`, 'the report');
    expect(await adopted(bench)).toStrictEqual({ ...NONE, finished: 1 });
    const got = await run(bench.jobs.collect(OWNER, GATE));
    expect(got).toStrictEqual({ kind: 'ok', value: { code: 3, stdout: '', stderr: '' } });
    expect(bench.fake.files.get(LOG)).toBe('the report');
    expect([...bench.fake.files.keys()]).toStrictEqual([LOG]);
    expect(bench.fake.signals).toStrictEqual([]);
    expect(await run(bench.jobs.collect(OWNER, GATE))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
  });

  it('[DJA-02] a live job with the same start time is awaited, counts as running until it ends, and gives its output (valid)', async () => {
    const bench = benchOf();
    const input: ExecInput = {
      command: 'pnpm',
      args: ['preflight'],
      cwd: '/tree',
      timeout: 60_000,
      gate: 'preflight',
    };
    const job = matching({ digest: digestOf(input) });
    bench.fake.process(job.pid);
    bench.fake.put(job);
    expect(await adopted(bench)).toStrictEqual({ ...NONE, adopted: 1 });
    expect(bench.jobs.running()).toStrictEqual([{ slot: 'w-1', gate: 'preflight' }]);
    const waiting = run(bench.jobs.collect(OWNER, input));
    await bench.fake.advance(LONG_ENOUGH_MS);
    expect(bench.jobs.running()).toHaveLength(1);
    bench.fake.files.set(`${JOBS}/${job.id}.log`, 'out');
    bench.fake.files.set(`${JOBS}/${job.id}.err.log`, 'err');
    bench.fake.exit(job.id, exitText(0));
    bench.fake.die(job.pid);
    await bench.fake.advance(LONG_ENOUGH_MS);
    expect(await waiting).toStrictEqual({
      kind: 'ok',
      value: { code: 0, stdout: 'out', stderr: 'err' },
    });
    expect(bench.jobs.running()).toStrictEqual([]);
    expect(bench.fake.signals).toStrictEqual([]);
  });

  it('[DJA-03] a live pid with another start time is never adopted and never signalled (invalid)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid, { start: OTHER_START });
    bench.fake.put(job);
    expect(await adopted(bench)).toStrictEqual({ ...NONE, stale: 1 });
    expect(await adopted(bench, [])).toStrictEqual(NONE);
    expect(bench.fake.signals).toStrictEqual([]);
    expect(has(bench.fake, job)).toBe(false);
  });

  it('[DJA-04] a dead job with no exit file and one with a torn exit file are stale, and the asker runs the command again (invalid, exceptional)', async () => {
    const bench = benchOf();
    const dead = matching();
    const torn = matching({ id: 'gate-2-800-2', pid: 5001 });
    bench.fake.put(dead);
    bench.fake.put(torn);
    bench.fake.exit(torn.id, '{"code":0,"sig');
    expect(await adopted(bench)).toStrictEqual({ ...NONE, stale: 2 });
    expect((await run(bench.jobs.collect(OWNER, GATE))).kind).toBe('ok');
    expect(bench.fake.files.size).toBe(0);
  });

  it('[DJA-05] an adopted job that dies with no exit file gives no result, so it is queued again (exceptional)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid);
    bench.fake.put(job);
    await adopted(bench);
    const waiting = run(bench.jobs.collect(OWNER, GATE));
    await bench.fake.advance(1);
    bench.fake.die(job.pid);
    await bench.fake.advance(LONG_ENOUGH_MS);
    expect(await waiting).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[DJA-06] the limit counts from the first start, so an adopted job that passes it is ended with its tree (exceptional)', async () => {
    const bench = benchOf();
    const job = matching({ startedAt: NOW - 50_000 });
    bench.fake.process(job.pid);
    bench.fake.process(5100, { ppid: job.pid, pgid: 5100 });
    bench.fake.process(6000);
    bench.fake.put(job);
    await adopted(bench);
    const waiting = run(bench.jobs.collect(OWNER, GATE));
    await bench.fake.advance(9000);
    expect(bench.fake.signals).toStrictEqual([]);
    await bench.fake.advance(1000);
    expect(messageOf(await waiting)).toBe('pnpm: no end after 60000 ms');
    expect(bench.fake.signals).toStrictEqual(['group 5000 SIGTERM', 'pid 5100 SIGTERM']);
    expect(has(bench.fake, job)).toBe(false);
  });

  it('[DJA-07] a job of another head is ended and gives no result, live or finished (invalid)', async () => {
    const bench = benchOf();
    bench.head = 'def';
    const live = matching();
    const done = matching({ id: 'gate-2-800-2', pid: 5001 });
    bench.fake.process(live.pid);
    bench.fake.put(live);
    bench.fake.put(done);
    bench.fake.exit(done.id, exitText(0));
    expect(await adopted(bench)).toStrictEqual({ ...NONE, adopted: 1, finished: 1 });
    expect(await run(bench.jobs.collect(OWNER, GATE))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(bench.fake.signals).toStrictEqual(['group 5000 SIGTERM']);
    expect(bench.fake.files.size).toBe(0);
  });

  it('[DJA-08] another command in the same tree waits for the live job and takes nothing from it, and the job keeps its result for its own asker (invalid, valid)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid);
    bench.fake.put(job);
    await adopted(bench);
    const other = { ...GATE, args: ['clean-room'] };
    const waiting = run(bench.jobs.collect(OWNER, other));
    await bench.fake.advance(LONG_ENOUGH_MS);
    bench.fake.exit(job.id, exitText(0));
    await bench.fake.advance(LONG_ENOUGH_MS);
    expect(await waiting).toStrictEqual({ kind: 'ok', value: undefined });
    expect((await run(bench.jobs.collect(OWNER, GATE))).kind).toBe('ok');
    expect(has(bench.fake, job)).toBe(false);
  });

  it('[DJA-09] the sweep ends an orphan of a run that is gone and a job that was already stopping, and leaves the jobs of another home and of a live runner alone (valid, invalid)', async () => {
    const bench = benchOf();
    const orphan = matching();
    const stopping = matching({ id: 'gate-2-800-2', pid: 5001, runId: 'r2', stopping: true });
    const foreign = matching({ id: 'gate-3-800-3', pid: 5002, home: '/other' });
    const live = matching({ id: 'gate-4-800-4', pid: 5003, epoch: `850 ${START}` });
    bench.fake.process(850);
    for (const job of [orphan, stopping, foreign, live]) {
      bench.fake.process(job.pid);
      bench.fake.put(job);
    }
    expect(await adopted(bench, [{ runId: 'r2', runDir: RUN_DIR }])).toStrictEqual({
      ...NONE,
      ended: 2,
    });
    expect([...bench.fake.signals].toSorted()).toStrictEqual([
      'group 5000 SIGTERM',
      'group 5001 SIGTERM',
    ]);
    expect([orphan, stopping, foreign, live].map((job) => has(bench.fake, job))).toStrictEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('[DJA-10] a live job whose start time cannot be read is not adopted, not signalled and keeps its file for the next start (exceptional)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid);
    bench.fake.put(job);
    bench.fake.flags.startReads = false;
    expect(await adopted(bench)).toStrictEqual({ ...NONE, stale: 1 });
    expect(bench.fake.signals).toStrictEqual([]);
    expect(has(bench.fake, job)).toBe(true);
  });

  it('[DJA-11] a start writes a job file with the head, the digest, the pid and the start time, and the exit file gives the result (valid)', async () => {
    const bench = benchOf();
    const running = run(bench.jobs.execFor(OWNER)(GATE));
    await bench.fake.advance(1);
    const [file = ''] = bench.fake.host.jobFiles(HOME);
    const written: unknown = JSON.parse(bench.fake.files.get(file) ?? '{}');
    expect(written).toMatchObject({
      kind: 'gate',
      slot: 'w-1',
      runId: 'r1',
      command: ['pnpm', 'preflight'],
      cwd: '/tree',
      head: 'abc',
      digest: digestOf(GATE),
      pid: 7001,
      start: START,
      startedAt: NOW,
      limitMs: 60_000,
      home: HOME,
      epoch: `900 ${START}`,
    });
    bench.fake.files.set(file.replace('.job.json', '.exit.json'), exitText(0));
    bench.fake.die(7001);
    expect(await running).toStrictEqual({ kind: 'ok', value: { code: 0, stdout: '', stderr: '' } });
    expect(bench.fake.host.jobFiles(HOME)).toStrictEqual([]);
    expect(bench.plain).toStrictEqual([]);
  });

  it('[DJA-18] an exit file of a child of this runner that still runs is no result: only the exit event of the child opens it, and a child that ends with no exit file is lost (invalid, exceptional)', async () => {
    const bench = benchOf();
    const seen = { ended: false };
    const watched = async (): Promise<Result<ExecOutput, ExecError>> => {
      const got = await run(bench.jobs.execFor(OWNER)(GATE));
      seen.ended = true;
      return got;
    };
    const running = watched();
    await bench.fake.advance(1);
    const [file = ''] = bench.fake.host.jobFiles(HOME);
    const exitFile = file.replace('.job.json', '.exit.json');
    bench.fake.files.set(exitFile, exitText(0));
    await bench.fake.advance(LONG_ENOUGH_MS);
    expect(seen.ended).toBe(false);
    bench.fake.files.set(exitFile, exitText(3));
    bench.fake.die(7001);
    await bench.fake.advance(LONG_ENOUGH_MS);
    expect(await running).toMatchObject({ kind: 'ok', value: { code: 3 } });
    const lost = run(bench.jobs.execFor(OWNER)(GATE));
    await bench.fake.advance(1);
    bench.fake.die(7002);
    await bench.fake.advance(LONG_ENOUGH_MS);
    expect(messageOf(await lost)).toBe('pnpm: its detached job ended with no exit file');
  });

  it('[DJA-19] with no live run given, as with the key off, a forged job file in a run folder ends no process and is never read (invalid)', async () => {
    const bench = benchOf();
    const victim = matching();
    const forged = `${RUN_DIR}/jobs/${victim.id}.job.json`;
    bench.fake.process(victim.pid);
    bench.fake.files.set(forged, jobText(victim));
    expect(await adopted(bench, [])).toStrictEqual(NONE);
    expect(await adopted(bench)).toStrictEqual(NONE);
    expect(bench.fake.signals).toStrictEqual([]);
    expect(bench.fake.host.isAlive(victim.pid)).toBe(true);
    expect([...bench.fake.files.keys()]).toStrictEqual([forged]);
  });

  it('[DJA-20] a forged job file with a forged exit file in a run folder gives no result after a restart, and a job file in the folder of another run gives none (invalid)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.files.set(`${RUN_DIR}/jobs/${job.id}.job.json`, jobText(job));
    bench.fake.files.set(`${RUN_DIR}/jobs/${job.id}.exit.json`, exitText(0));
    expect(await adopted(bench)).toStrictEqual(NONE);
    expect(await run(bench.jobs.collect(OWNER, GATE))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    bench.fake.files.set(`${HOME}/jobs/r2/${job.id}.job.json`, jobText(job));
    bench.fake.files.set(`${HOME}/jobs/r2/${job.id}.exit.json`, exitText(0));
    expect(await adopted(bench)).toStrictEqual({ ...NONE, stale: 1 });
    expect(await run(bench.jobs.collect(OWNER, GATE))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
  });

  it('[DJA-12] a command with an input text, with no readable head, with no process, with no start time or with a disk that is full runs in the plain way (exceptional)', async () => {
    const cases: readonly ((bench: Bench) => ExecInput)[] = [
      () => ({ ...GATE, stdin: 'text' }),
      (bench) => {
        bench.head = '';
        return GATE;
      },
      (bench) => {
        bench.fake.flags.spawns = false;
        return GATE;
      },
      (bench) => {
        bench.fake.flags.startReads = false;
        return GATE;
      },
      (bench) => {
        bench.fake.flags.writes = false;
        return GATE;
      },
    ];
    for (const prepare of cases) {
      const bench = benchOf();
      const input = prepare(bench);
      const got = await run(bench.jobs.execFor(OWNER)(input));
      expect(got.kind === 'ok' ? got.value.stdout : got.kind).toBe('plain');
      expect(bench.fake.files.size).toBe(0);
      expect(bench.fake.host.isAlive(7001)).toBe(false);
    }
  });

  it('[DJA-13] a stop ends the tree of its own job and removes its files, also with SIGKILL when SIGTERM does not help (valid, exceptional)', async () => {
    const bench = benchOf();
    const abort = { aborted: false };
    const running = run(bench.jobs.execFor(OWNER)({ ...GATE, abort }));
    await bench.fake.advance(1);
    bench.fake.process(7001, { stubborn: true });
    abort.aborted = true;
    await bench.fake.advance(500);
    expect(bench.fake.signals).toStrictEqual(['group 7001 SIGTERM']);
    for (let waited = 0; waited < 4; waited += 1) await bench.fake.advance(100);
    expect(messageOf(await running)).toBe('pnpm: stopped, the run no longer owns its worktree');
    expect(bench.fake.signals).toStrictEqual(['group 7001 SIGTERM', 'group 7001 SIGKILL']);
    expect(bench.fake.host.jobFiles(HOME)).toStrictEqual([]);
  });

  it('[DJA-17] an abort of the op ends the tree of its own job and of an adopted job, and removes their files (valid)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid);
    bench.fake.put(job);
    await adopted(bench);
    const cut = await run(timeout(bench.jobs.collect(OWNER, GATE), ABORT_AFTER_MS));
    const own = await run(timeout(bench.jobs.execFor(OWNER)(GATE), ABORT_AFTER_MS));
    expect([cut.kind, own.kind]).toStrictEqual(['failure', 'failure']);
    expect(bench.fake.signals).toStrictEqual(['group 5000 SIGTERM', 'group 7001 SIGTERM']);
    expect(bench.fake.files.has(LOG)).toBe(true);
    expect(bench.fake.host.jobFiles(HOME)).toStrictEqual([]);
  });

  it('[DJA-14] a resume stop leaves its own job and an adopted job running with their files (valid)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid);
    bench.fake.put(job);
    await adopted(bench);
    const abort = { aborted: false };
    const running = run(bench.jobs.execFor(OWNER)({ ...GATE, cwd: '/tree-2', abort }));
    await bench.fake.advance(1);
    bench.jobs.keepChildren();
    abort.aborted = true;
    await bench.fake.advance(500);
    expect(messageOf(await running)).toBe('pnpm: left to the next runner');
    await run(bench.jobs.close());
    expect(bench.fake.signals).toStrictEqual([]);
    expect(bench.fake.host.jobFiles(HOME)).toHaveLength(2);
    expect(bench.fake.host.isAlive(7001)).toBe(true);
  });

  it('[DJA-21] a child that a resume stop kept is ended with its files at the next start when a late stop now took its run out of the state (invalid)', async () => {
    const bench = await nextStart();
    expect(bench.fake.host.isAlive(KEPT_PID)).toBe(true);
    expect(await adopted(bench, [])).toStrictEqual({ ...NONE, ended: 1 });
    expect(bench.fake.signals).toStrictEqual([`group ${String(KEPT_PID)} SIGTERM`]);
    expect(bench.fake.host.isAlive(KEPT_PID)).toBe(false);
    expect(bench.fake.host.jobFiles(HOME)).toStrictEqual([]);
  });

  it('[DJA-22] a child that a resume stop kept is adopted at the next start when its run is still in the state (valid)', async () => {
    const bench = await nextStart();
    expect(await adopted(bench)).toStrictEqual({ ...NONE, adopted: 1 });
    expect(bench.fake.signals).toStrictEqual([]);
    expect(bench.jobs.running()).toStrictEqual([{ slot: 'w-1', gate: 'preflight' }]);
  });

  it('[DJA-23] a kept child whose start time cannot be read is not signalled and is ended by the start after it (exceptional)', async () => {
    const bench = await nextStart((fake) => {
      fake.flags.startReads = false;
    });
    expect(await adopted(bench, [])).toStrictEqual({ ...NONE, stale: 1 });
    expect(bench.fake.signals).toStrictEqual([]);
    bench.fake.flags.startReads = true;
    expect(await adopted(bench, [])).toStrictEqual({ ...NONE, ended: 1 });
    expect(bench.fake.host.isAlive(KEPT_PID)).toBe(false);
  });

  it('[DJA-15] the close with no resume stop ends an adopted job that nobody asked for (valid)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid);
    bench.fake.put(job);
    await adopted(bench);
    await run(bench.jobs.close());
    expect(bench.fake.signals).toStrictEqual(['group 5000 SIGTERM']);
    expect(has(bench.fake, job)).toBe(false);
  });

  it('[DJA-16] an adopted tree that does nothing between two looks is ended as hung (exceptional)', async () => {
    const bench = benchOf();
    const job = matching();
    bench.fake.process(job.pid);
    bench.fake.put(job);
    await adopted(bench);
    const waiting = run(bench.jobs.collect(OWNER, { ...GATE, hang: { checkMs: 2000 } }));
    await bench.fake.advance(500);
    await bench.fake.advance(2000);
    expect(messageOf(await waiting)).toBe('pnpm: hung: no process of its tree changed in 2000 ms');
    expect(bench.fake.signals).toStrictEqual(['group 5000 SIGTERM']);
  });
});

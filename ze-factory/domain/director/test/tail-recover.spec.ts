import { err, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError, TrackerError } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_RUN, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import type { FinishDeps } from '../src/finish-types.ts';
import {
  TAIL_BAD_FILE,
  TAIL_DONE_FILE,
  TAIL_FILE,
  tailKey,
  TRACE_PENDING_FILE,
} from '../src/finish-tail.ts';
import { isTraceOf, parseTailRecord, recoverTails } from '../src/tail-recover.ts';
import { finishBench, GREEN_READY_BODIES, prepareFiles } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const ROOT = SAMPLE_RUN_DIR.slice(0, SAMPLE_RUN_DIR.length - SAMPLE_RUN.length - 1);
const SEED: FinishSeed = {
  state: 'plan',
  effects: [],
  result: { outcome: 'completed', releaseReason: 'done' },
};

interface Started {
  readonly key: string;
  readonly work: Op<void, StateError>;
}

async function abandoned(): Promise<FinishBench> {
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED, GREEN_READY_BODIES);
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'run-id', `${SAMPLE_RUN}\n`));
  const deps: FinishDeps = { ...bench.deps, detachTail: true };
  await run(finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }));
  return bench;
}

async function recover(
  bench: FinishBench,
  over: {
    readonly roots?: readonly string[];
    readonly live?: ReadonlySet<string>;
    readonly has?: boolean;
    readonly deps?: FinishDeps;
  } = {},
): Promise<{ readonly count: number | undefined; readonly started: readonly Started[] }> {
  const started: Started[] = [];
  const done = await run(
    recoverTails(over.deps ?? bench.deps, {
      roots: over.roots ?? [ROOT],
      live: () => over.live ?? new Set<string>(),
      has: () => over.has ?? false,
      start: (key, work) => {
        started.push({ key, work });
      },
    }),
  );
  return { count: done.kind === 'ok' ? done.value : undefined, started };
}

async function recoverAndRun(bench: FinishBench): Promise<number | undefined> {
  const { count, started } = await recover(bench);
  for (const entry of started) await run(entry.work);
  return count;
}

function traces(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('TRACE'));
}

function events(bench: FinishBench, name: string) {
  return bench.log.events.filter((event) => event.event === name);
}

async function has(bench: FinishBench, name: string): Promise<boolean> {
  const found = await run(bench.files.runs.exists(SAMPLE_RUN_DIR, name));
  return found.kind === 'ok' && found.value;
}

async function write(bench: FinishBench, name: string, text: string): Promise<void> {
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, name, text));
}

function refusing(bench: FinishBench): FinishDeps {
  const { tracker } = bench.deps;
  const error = new TrackerError({
    message: 'lane',
    class: 'rate-limited',
    status: undefined,
    write: true,
    refused: 'lane',
  });
  const postComment = (n: number, body: string) =>
    body.startsWith('TRACE')
      ? async () => Promise.resolve(err(error))
      : tracker.postComment(n, body);
  return { ...bench.deps, tracker: { ...tracker, postComment } };
}

function unreadAfterRelease(bench: FinishBench, refused: TrackerError['refused']): FinishDeps {
  const { tracker } = bench.deps;
  const error = new TrackerError({
    message: 'no read',
    class: refused === undefined ? 'unrecognized' : 'rate-limited',
    status: undefined,
    write: false,
    refused,
  });
  let released = false;
  const postComment = (n: number, body: string) => {
    released ||= body.startsWith('RELEASED');
    return tracker.postComment(n, body);
  };
  const comments: FinishDeps['tracker']['comments'] = (n, since) =>
    released ? async () => Promise.resolve(err(error)) : tracker.comments(n, since);
  return { ...bench.deps, tracker: { ...tracker, postComment, comments } };
}

async function finishedUnread(
  refused: TrackerError['refused'],
  detachTail: boolean,
): Promise<FinishBench> {
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED, GREEN_READY_BODIES);
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'run-id', `${SAMPLE_RUN}\n`));
  const deps: FinishDeps = { ...unreadAfterRelease(bench, refused), detachTail };
  await run(finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }));
  for (const entry of bench.later) await run(entry.work);
  return bench;
}

function unwritable(deps: FinishDeps, from: number): FinishDeps {
  let writes = 0;
  const failing: FinishDeps['files']['write'] = (dir, name, text) => {
    if (name === TAIL_FILE) writes += 1;
    return name === TAIL_FILE && writes >= from
      ? async () =>
          Promise.resolve(err(new StateError({ message: 'disk', file: name, problems: [] })))
      : deps.files.write(dir, name, text);
  };
  return { ...deps, files: { ...deps.files, write: failing } };
}

async function finishedUnwritable(from: number, detachTail: boolean): Promise<FinishBench> {
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED, GREEN_READY_BODIES);
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'run-id', `${SAMPLE_RUN}\n`));
  const deps: FinishDeps = { ...unwritable(refusing(bench), from), detachTail };
  await run(finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }));
  for (const entry of bench.later) await run(entry.work);
  return bench;
}

async function refusedInline(): Promise<FinishBench> {
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED, GREEN_READY_BODIES);
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'run-id', `${SAMPLE_RUN}\n`));
  await run(
    finishRun(refusing(bench), { slot: bench.input.slot, from: 'result', stopping: 'none' }),
  );
  return bench;
}

describe('tail recovery: unit tests generated from this BDD description: Given a run folder with a tail.json that a dead process left, When a new process starts and scans the run folders, Then it posts the pending TRACE once, renames the record and logs run-ended once, and a second scan does nothing (FTLR-01); When the TRACE is on the issue already, Then nothing is posted twice (FTLR-02); When the folder is live, the record is bad or the record is forged, Then nothing is posted (FTLR-03 to FTLR-05); When the key runs already or one root cannot be listed, Then nothing starts twice and the other roots are still scanned (FTLR-06, FTLR-07); When the write lane refuses the TRACE, Then the record stays and a later scan posts it once (FTLR-08), also for a detached tail (FTLR-09) and for a finish that posts inline (FTLR-10); When the lane or a pause refuses the read before the post, Then the TRACE stays owed, detached and inline (FTLR-11, FTLR-12), and a read that fails for another cause or works keeps the earlier outcome (FTLR-13); When the pending record of an owed TRACE cannot be written, Then an event names the kept file (FTLR-14) and run-ended is logged once, not again by the scan (FTLR-15)', () => {
  it('[FTLR-01] a pending tail is finished once at the next start and not twice (valid)', async () => {
    const bench = await abandoned();
    expect(traces(bench)).toStrictEqual([]);
    expect(await recoverAndRun(bench)).toBe(1);
    expect(traces(bench)).toHaveLength(1);
    expect(await has(bench, TAIL_FILE)).toBe(false);
    expect(await has(bench, TAIL_DONE_FILE)).toBe(true);
    expect(await recoverAndRun(bench)).toBe(0);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'run-ended')).toHaveLength(1);
    expect(events(bench, 'run-ended')[0]?.detail).toMatchObject({ tokens: null });
    expect(events(bench, 'tail-ended')[0]?.detail).toMatchObject({ recovered: true });
  });

  it('[FTLR-02] a TRACE that the dead process posted already is not posted again (valid)', async () => {
    const bench = await abandoned();
    const read = await run(bench.files.runs.read(SAMPLE_RUN_DIR, TRACE_PENDING_FILE));
    await run(
      bench.tracker.postComment(SAMPLE_ISSUE, read.kind === 'ok' ? (read.value ?? '') : ''),
    );
    expect(await recoverAndRun(bench)).toBe(1);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'tail-ended')[0]?.detail).toMatchObject({ posted: 'present' });
  });

  it('[FTLR-03] a folder of a live run is skipped (invalid)', async () => {
    const bench = await abandoned();
    const { count, started } = await recover(bench, { live: new Set([SAMPLE_RUN_DIR]) });
    expect(count).toBe(0);
    expect(started).toStrictEqual([]);
  });

  it('[FTLR-04] a bad record is renamed to tail-bad.json and posts nothing (invalid)', async () => {
    const bench = await abandoned();
    await write(bench, TAIL_FILE, '{"v":2}');
    expect(await recoverAndRun(bench)).toBe(0);
    expect(await has(bench, TAIL_BAD_FILE)).toBe(true);
    expect(events(bench, 'tail-unreadable')).toHaveLength(1);
    expect(traces(bench)).toStrictEqual([]);
    expect(parseTailRecord('not json')).toBeUndefined();
  });

  it('[FTLR-05] a forged record posts nothing: another run id, a text that is no TRACE of the run, an issue with no claim of the run (invalid)', async () => {
    const otherID = await abandoned();
    await write(otherID, 'run-id', 'octo/mbp/mbp-worker-9@20261218T100000Z\n');
    await recoverAndRun(otherID);
    const noTrace = await abandoned();
    await write(noTrace, TRACE_PENDING_FILE, 'CLAIM stage=plan run=x');
    await recoverAndRun(noTrace);
    for (const bench of [otherID, noTrace]) {
      expect(traces(bench)).toStrictEqual([]);
      expect(events(bench, 'tail-refused')).toHaveLength(1);
      expect(await has(bench, TAIL_BAD_FILE)).toBe(true);
    }
    const noClaim = await abandoned();
    const text = await run(noClaim.files.runs.read(SAMPLE_RUN_DIR, TAIL_FILE));
    const forged = (text.kind === 'ok' ? (text.value ?? '') : '').replace(
      `"issue": ${String(SAMPLE_ISSUE)}`,
      '"issue": 1',
    );
    await write(noClaim, TAIL_FILE, forged);
    await recoverAndRun(noClaim);
    expect(noClaim.tracker.commentsOf(1)).toStrictEqual([]);
    expect(events(noClaim, 'tail-refused')[0]?.detail).toMatchObject({ why: 'no-claim' });
    expect(isTraceOf(`TRACE worker=w run=${SAMPLE_RUN}`, 'other')).toBe(false);
  });

  it('[FTLR-06] a tail whose key runs already starts nothing (exceptional)', async () => {
    const bench = await abandoned();
    const { count, started } = await recover(bench, { has: true });
    expect(count).toBe(0);
    expect(started).toStrictEqual([]);
    expect(tailKey(SAMPLE_RUN)).toBe(`tail:${SAMPLE_RUN}`);
  });

  it('[FTLR-07] a root that cannot be listed does not stop the scan of the other roots (exceptional)', async () => {
    const bench = await abandoned();
    const files = bench.deps.files;
    const deps: FinishDeps = {
      ...bench.deps,
      files: {
        ...files,
        listRuns: (root: string) =>
          root === '/gone'
            ? op('gone-root')(async () => Promise.resolve(panic('no such root')))
            : files.listRuns(root),
      },
    };
    const { count, started } = await recover(bench, { roots: ['/gone', ROOT], deps });
    expect(count).toBe(1);
    expect(started.map((entry) => entry.key)).toStrictEqual([tailKey(SAMPLE_RUN)]);
  });

  it('[FTLR-08] a TRACE that the lane refuses in a recovery stays for the next scan, which posts it once (exceptional)', async () => {
    const bench = await abandoned();
    const { started } = await recover(bench, { deps: refusing(bench) });
    for (const entry of started) await run(entry.work);
    expect(traces(bench)).toStrictEqual([]);
    expect(await has(bench, TAIL_FILE)).toBe(true);
    expect(events(bench, 'run-ended')).toHaveLength(0);
    await recoverAndRun(bench);
    await recoverAndRun(bench);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'run-ended')).toHaveLength(1);
  });

  it('[FTLR-09] a detached tail whose TRACE the lane refuses keeps its record, and run-ended is logged once (exceptional)', async () => {
    const bench = finishBench(SEED);
    await prepareFiles(bench, SEED, GREEN_READY_BODIES);
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'run-id', `${SAMPLE_RUN}\n`));
    const deps: FinishDeps = { ...refusing(bench), detachTail: true };
    await run(finishRun(deps, { slot: bench.input.slot, from: 'result', stopping: 'none' }));
    for (const entry of bench.later) await run(entry.work);
    expect(traces(bench)).toStrictEqual([]);
    expect(await has(bench, TAIL_FILE)).toBe(true);
    expect(await recoverAndRun(bench)).toBe(1);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'run-ended')).toHaveLength(1);
  });

  it('[FTLR-10] a TRACE that the lane refuses at the end of a finish is posted by a later scan (exceptional)', async () => {
    const bench = await refusedInline();
    expect(traces(bench)).toStrictEqual([]);
    expect(await recoverAndRun(bench)).toBe(1);
    expect(traces(bench)).toHaveLength(1);
    expect(await has(bench, TAIL_DONE_FILE)).toBe(true);
    expect(events(bench, 'run-ended')).toHaveLength(1);
  });

  it('[FTLR-11] a detached tail whose read is refused keeps its record, and a later scan posts once (exceptional)', async () => {
    for (const refused of ['lane', 'paused'] as const) {
      const bench = await finishedUnread(refused, true);
      expect(traces(bench)).toStrictEqual([]);
      expect(await has(bench, TAIL_FILE)).toBe(true);
      await recoverAndRun(bench);
      expect(traces(bench)).toHaveLength(1);
      expect(events(bench, 'run-ended')).toHaveLength(1);
    }
  });

  it('[FTLR-12] a finish that posts inline and whose read is refused leaves a pending tail (exceptional)', async () => {
    const bench = await finishedUnread('lane', false);
    expect(traces(bench)).toStrictEqual([]);
    expect(await recoverAndRun(bench)).toBe(1);
    expect(traces(bench)).toHaveLength(1);
  });

  it('[FTLR-13] a read that fails for another cause leaves no pending tail, detached or inline (invalid)', async () => {
    for (const detached of [true, false]) {
      const bench = await finishedUnread(undefined, detached);
      expect(await has(bench, TAIL_FILE)).toBe(false);
      expect(await has(bench, TAIL_DONE_FILE)).toBe(detached);
      expect(traces(bench)).toStrictEqual([]);
    }
  });

  it('[FTLR-14] an owed inline TRACE whose record cannot be written logs the kept file and ends the run (exceptional)', async () => {
    const bench = await finishedUnwritable(1, false);
    expect(events(bench, 'tail-unwritten')).toMatchObject([
      { detail: { runId: SAMPLE_RUN, kept: 'trace-unposted.md' } },
    ]);
    expect(await has(bench, 'trace-unposted.md')).toBe(true);
    expect(await has(bench, TAIL_FILE)).toBe(false);
    expect(events(bench, 'run-ended')).toHaveLength(1);
  });

  it('[FTLR-15] a detached tail whose ended mark cannot be written logs run-ended once, also after the scan (exceptional)', async () => {
    const bench = await finishedUnwritable(2, true);
    expect(events(bench, 'run-ended')).toHaveLength(1);
    expect(await recoverAndRun(bench)).toBe(1);
    expect(traces(bench)).toHaveLength(1);
    expect(events(bench, 'run-ended')).toHaveLength(1);
  });
});

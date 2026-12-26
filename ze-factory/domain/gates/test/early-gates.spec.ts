import { describe, expect, it } from '@rstest/core';
import { op, run, scope } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { valueOp } from '@better-effect/zf-model';
import type { ExecError } from '@better-effect/zf-model';
import type { CommitFacts, Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { FAKE_SHA, FAKE_TREE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import { earlyGatesFor, earlyRun, sameCommit } from '../src/early-gates.ts';
import type { EarlyRun } from '../src/early-gates.ts';
import { runGates } from '../src/gates.ts';
import type { GateDeps, GateResult } from '../src/gates.ts';
import {
  MAIN_SHA,
  MODULES_TEXT,
  RUNNER,
  WORKTREE,
  setup,
  storedGatesOf,
} from './support/gate-bench.ts';
import type { Made } from './support/gate-bench.ts';

const EARLY = '/work/early';
const SNAPSHOT_SHA = 'd'.repeat(40);
const PARENT = 'e'.repeat(40);
const OTHER = 'f'.repeat(40);
const COMMIT = { tree: FAKE_TREE, parents: [PARENT], message: 'Edit the scope' };
const SNAPSHOT: CommitFacts = { sha: SNAPSHOT_SHA, ...COMMIT };
const COMMITTED: CommitFacts = { sha: FAKE_SHA, ...COMMIT };
const LOCAL = ['clean-tree', 'has-commits', 'clean-room', 'vocabulary'];
const GATES = ['clean-room', 'vocabulary'];
const SHORT_MS = 20;

interface Script {
  readonly committed?: CommitFacts;
  readonly place?: Op<string | undefined>;
  readonly git?: GitSeed;
  readonly earlyModules?: string;
  readonly exec?: (inner: Exec) => Exec;
}

interface Told {
  readonly made: Made;
  readonly early: EarlyRun;
  readonly gated: () => Promise<GateResult>;
}

function bench(script: Script = {}): Told {
  const made = setup({
    runner: RUNNER,
    files: { [`${EARLY}/node_modules/.modules.yaml`]: script.earlyModules ?? MODULES_TEXT },
    git: {
      heads: { [EARLY]: SNAPSHOT_SHA },
      commitFacts: { [FAKE_SHA]: script.committed ?? COMMITTED },
      ...script.git,
    },
    input: { localGates: LOCAL },
  });
  const exec = script.exec?.(made.deps.exec) ?? made.deps.exec;
  const deps: GateDeps = { ...made.deps, exec };
  const early = earlyRun({
    snapshot: SNAPSHOT,
    gates: GATES,
    place: script.place ?? valueOp(EARLY),
    deps,
    input: made.input,
  });
  const gated = async (): Promise<GateResult> => {
    const ended = await run(runGates({ ...deps, early: early.passes }, made.input));
    return ended.kind === 'ok' ? ended.value : { kind: 'failed', cause: ended.kind };
  };
  return { made, early, gated };
}

function placesOf(made: Made): readonly string[] {
  return made.exec.calls.flatMap((call) => {
    const name = /gate-\d+-(.+)\.log$/u.exec(call.logFile ?? '')?.[1];
    return name === undefined ? [] : [`${name} in ${call.cwd ?? ''}`];
  });
}

function whysOf(made: Made): readonly unknown[] {
  return made.log.events
    .filter((event) => event.event === 'early-gates-discarded')
    .map((event) => event.detail?.['why']);
}

function namesOf(made: Made): readonly string[] {
  return made.log.events.map((event) => event.event);
}

function slowIn(folder: string, ms: number): (inner: Exec) => Exec {
  return (inner) => (input: ExecInput) =>
    op<{ errors: ExecError }>('slow-exec')(async (ctx): Promise<ExecOutput> => {
      if (input.cwd === folder) await ctx.sleep(ms);
      return ctx.use(inner(input));
    });
}

async function paused(ms: number): Promise<void> {
  await run(op('short-pause')(async (ctx) => ctx.sleep(ms)));
}

const BOTH_EARLY = [`clean-room in ${EARLY}`, `vocabulary in ${EARLY}`];
const BOTH_LATE = [`clean-room in ${WORKTREE}`, `vocabulary in ${WORKTREE}`];

describe('early gates: unit tests generated from this BDD description: Given a commit that the director made of the staged files and a tree at that commit, When the gates run there before the commit and the finish asks for their passes, Then a pass counts for a commit with the same tree, parents and message and is stored under that commit (EGT-01), another tree, message or parent stops the early run and every gate runs again (EGT-02), a tree that is not ready is not waited for (EGT-03), a failed early gate gives no result and the gate runs again (EGT-04), other modules or another base give no pass and no wait (EGT-05), a gate that still runs is waited for (EGT-06), only gates with a stored pass start early (EGT-07), no tree and an unreadable commit leave the gates as they are (EGT-08), the early run has its own logs, events and passes (EGT-09), and a snapshot that is discarded gives no pass later (EGT-10)', () => {
  it('[EGT-01] the passes of the same tree are used, no command runs twice, and each pass is stored under the committed head (valid)', async () => {
    const { made, early, gated } = bench();
    await run(early.work);
    const result = await gated();
    expect(result).toStrictEqual({
      kind: 'pass',
      head: FAKE_SHA,
      notes: [
        'clean-room: passed on the same files before the commit',
        'vocabulary: passed on the same files before the commit',
      ],
    });
    expect(placesOf(made)).toStrictEqual(BOTH_EARLY);
    const stored = await run(made.passes.read());
    expect(stored.kind === 'ok' ? stored.value.map((pass) => pass.head) : []).toStrictEqual([
      FAKE_SHA,
      FAKE_SHA,
    ]);
    const used = made.log.events.filter((event) => event.event === 'gate-pass-early');
    expect(used.map((event) => event.detail)).toMatchObject([
      { gate: 'clean-room', tree: FAKE_TREE, head: FAKE_SHA, snapshot: SNAPSHOT_SHA },
      { gate: 'vocabulary', tree: FAKE_TREE, head: FAKE_SHA, snapshot: SNAPSHOT_SHA },
    ]);
  });

  it('[EGT-02] a commit with another tree, another message or another parent discards the early run, and every gate runs on the commit (invalid)', async () => {
    const others: readonly CommitFacts[] = [
      { ...COMMITTED, tree: OTHER },
      { ...COMMITTED, message: 'Edit another scope' },
      { ...COMMITTED, parents: [PARENT, OTHER] },
      { ...COMMITTED, parents: [] },
    ];
    for (const committed of others) {
      expect(sameCommit(committed, SNAPSHOT)).toBe(false);
      const { made, early, gated } = bench({ committed });
      await run(early.work);
      expect(await gated()).toMatchObject({ kind: 'pass', notes: [] });
      expect(placesOf(made)).toStrictEqual([...BOTH_EARLY, ...BOTH_LATE]);
      expect(whysOf(made)).toStrictEqual(['another-tree']);
      expect(namesOf(made)).not.toContain('gate-pass-early');
    }
  });

  it('[EGT-03] a tree that is not ready is not waited for: its work is stopped and the gates run (exceptional)', async () => {
    let cut = false;
    const place = op('endless-place')(async (ctx): Promise<string | undefined> => {
      try {
        await ctx.sleep(600_000);
        return EARLY;
      } finally {
        cut = ctx.signal.aborted;
      }
    });
    const { made, early, gated } = bench({ place });
    const work = run(early.work);
    expect((await gated()).kind).toBe('pass');
    expect((await work).kind).toBe('ok');
    expect(cut).toBe(true);
    expect(whysOf(made)).toStrictEqual(['not-ready']);
    expect(placesOf(made)).toStrictEqual(BOTH_LATE);
  });

  it('[EGT-04] an early gate that fails gives no follow-up: the gate runs on the commit and its own answer counts (invalid)', async () => {
    let seen = 0;
    const failsOnce =
      (inner: Exec): Exec =>
      (input) =>
        op<{ errors: ExecError }>('fails-early')(async (ctx): Promise<ExecOutput> => {
          const output = await ctx.use(inner(input));
          if (input.gate !== 'vocabulary') return output;
          seen += 1;
          return seen === 1 ? { ...output, code: 1 } : output;
        });
    const { made, early, gated } = bench({ exec: failsOnce });
    await run(early.work);
    const result = await gated();
    expect(result.kind).toBe('pass');
    expect(placesOf(made)).toStrictEqual([...BOTH_EARLY, `vocabulary in ${WORKTREE}`]);
    expect(await storedGatesOf(made)).toStrictEqual(GATES);
    const failure = await run(made.passes.lastFailure('run-1'));
    expect(failure).toMatchObject({ kind: 'ok', value: undefined });
  });

  it('[EGT-05] other installed modules, and a main that moved, give no pass and no wait for the gate that still runs (invalid)', async () => {
    const other = bench({ earlyModules: 'layout: other' });
    await run(other.early.work);
    expect((await other.gated()).kind).toBe('pass');
    expect(placesOf(other.made)).toStrictEqual([...BOTH_EARLY, ...BOTH_LATE]);
    const moved = bench({
      git: {
        mergeBases: { [`${EARLY}|origin/main`]: OTHER, [`${WORKTREE}|origin/main`]: MAIN_SHA },
      },
      exec: slowIn(EARLY, 600_000),
    });
    const stopped = await run(
      scope<string>(async (children) => {
        const work = children.spawn(moved.early.work);
        await paused(SHORT_MS);
        expect((await moved.gated()).kind).toBe('pass');
        expect(placesOf(moved.made)).toStrictEqual(BOTH_LATE);
        work.abort('over');
        return (await work.done).kind;
      }),
    );
    expect(stopped).toMatchObject({ kind: 'ok', value: 'aborted' });
  });

  it('[EGT-06] the finish waits for an early gate that still runs on the same tree, and does not run it again (valid)', async () => {
    const { made, early, gated } = bench({ exec: slowIn(EARLY, 300) });
    const work = run(early.work);
    await paused(SHORT_MS);
    expect((await gated()).kind).toBe('pass');
    await work;
    expect(placesOf(made)).toStrictEqual(BOTH_EARLY);
  });

  it('[EGT-07] only a gate of the stage whose pass can be stored starts early, never the preflight and never a gate that runs only in CI (valid, invalid)', () => {
    const local = [
      'clean-tree',
      'remote-moved',
      'red-scope',
      'clean-room',
      'preflight',
      'red-proof',
    ];
    expect(earlyGatesFor('red', local, [])).toStrictEqual(['clean-room', 'red-proof']);
    expect(earlyGatesFor('red', local, ['red-proof'])).toStrictEqual(['clean-room']);
    expect(earlyGatesFor('green', ['clean-tree'], [])).toStrictEqual([]);
    expect(earlyGatesFor('green', undefined, [])).not.toContain('preflight');
  });

  it('[EGT-08] with no early tree, and with a commit that cannot be read, the gates run as before (exceptional)', async () => {
    const none = bench({ place: valueOp(undefined) });
    await run(none.early.work);
    expect((await none.gated()).kind).toBe('pass');
    expect(placesOf(none.made)).toStrictEqual(BOTH_LATE);
    const unread = bench();
    await run(unread.early.work);
    unread.made.git.failNext('commitFacts', 'gone');
    unread.made.git.failNext('commitFacts', 'gone');
    expect((await unread.gated()).kind).toBe('pass');
    expect(placesOf(unread.made)).toStrictEqual([...BOTH_EARLY, ...BOTH_LATE]);
  });

  it('[EGT-09] the early run writes its logs in its own folder, names its events apart and stores no pass by itself (valid)', async () => {
    const { made, early } = bench();
    await run(early.work);
    const logs = made.exec.calls.flatMap((call) => call.logFile ?? []);
    expect(logs.every((file) => file.startsWith(`${SAMPLE_RUN_DIR}/early/logs/`))).toBe(true);
    expect(namesOf(made)).toStrictEqual([
      'early-gates-ready',
      'early-gate-ran',
      'early-gate-ran',
      'early-gates-ended',
    ]);
    expect(made.log.events.at(-1)?.detail).toMatchObject({ result: 'pass', passes: GATES });
    expect(await storedGatesOf(made)).toStrictEqual([]);
  });

  it('[EGT-10] after a discard no later question gets a pass, also with the files of the snapshot (exceptional)', async () => {
    const { made, early } = bench();
    await run(early.work);
    const read = async (commit: CommitFacts) =>
      run(
        early.passes.passOf(
          {
            gate: 'vocabulary',
            config: 'x',
            head: commit.sha,
            base: MAIN_SHA,
            modules: 'm',
            runner: RUNNER,
          },
          commit,
        ),
      );
    expect(await read({ ...COMMITTED, tree: OTHER })).toMatchObject({ value: undefined });
    expect(await read(COMMITTED)).toMatchObject({ value: undefined });
    expect(whysOf(made)).toStrictEqual(['another-tree']);
  });
});

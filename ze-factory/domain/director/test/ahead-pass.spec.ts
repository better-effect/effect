import { op, run } from '@better-effect/kernel';
import type { Exec } from '@better-effect/zf-ports';
import { describe, expect, it } from '@rstest/core';
import { GhRateLimitError, PickError } from '@better-effect/tools-pick';
import {
  DEFAULT_PREPARE_AHEAD,
  DEFAULT_READY_BUFFER,
  serialLock,
  valueOp,
} from '@better-effect/zf-model';
import type { PrepareAheadConfig, WorktreeRecord } from '@better-effect/zf-model';
import { candidateRig, redIssue, twoSlots } from '@better-effect/zf-claims/testkit';
import type { CandidateRig } from '@better-effect/zf-claims/testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { aheadMarkOf, aheadNoteText } from '@better-effect/zf-worktrees';
import {
  fakeGit,
  sampleRun,
  sampleSlot,
  sampleState,
  scriptedExec,
} from '@better-effect/zf-testkit';
import { adoptFor } from '../src/ahead-adopt.ts';
import { aheadPass } from '../src/ahead-pass.ts';
import type { AheadPorts } from '../src/ahead-pass.ts';
import { aheadPaths, aheadPlanOf, newAheadMemory } from '../src/ahead-state.ts';

const ROOT = '/main/.worktrees';
const INSTANCE = 'inst-a';
const MAIN = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const SLOT_RUN = 'octo/mbp/mbp-worker-1@20261223T100000Z';
const ON: PrepareAheadConfig = { ...DEFAULT_PREPARE_AHEAD, count: 2, minFreeGb: 1 };
const GB = 1_000_000_000;
const TURNS = 20_000;
const HOOKS = Object.fromEntries(
  [7, 8, 9].map((issue) => [`${ROOT}/red-${String(issue)}/.husky/_/pre-push`, 'hook']),
);

interface Rig {
  readonly r: CandidateRig;
  readonly git: ReturnType<typeof fakeGit>;
  readonly exec: ReturnType<typeof scriptedExec>;
  readonly ports: AheadPorts;
}

function rigOf(
  patch: {
    readonly config?: PrepareAheadConfig;
    readonly spare?: () => boolean;
    readonly free?: number | undefined;
    readonly git?: Parameters<typeof fakeGit>[0];
    readonly exec?: Exec;
    readonly seed?: Parameters<typeof candidateRig>[0];
  } = {},
): Rig {
  const r = candidateRig({
    state: twoSlots(),
    numbers: [7, 8, 9],
    issues: [redIssue(7), redIssue(8), redIssue(9)],
    ...patch.seed,
  });
  const git = fakeGit({ remote: { 'origin/main': MAIN }, ...patch.git });
  const scripted = scriptedExec();
  const exec = patch.exec ?? scripted;
  const files = { ...memoryFolder(HOOKS), list: () => valueOp([]) };
  const free = 'free' in patch ? patch.free : 50 * GB;
  const ports: AheadPorts = {
    git,
    lock: serialLock(),
    instance: INSTANCE,
    log: r.log,
    now: () => r.clock.now(),
    sleep: async () => Promise.resolve(),
    config: patch.config ?? ON,
    files,
    execFor: () => exec,
    heavy: { spare: patch.spare ?? ((): boolean => true) },
    candidates: r.ports,
    login: () => 'octo',
    machine: () => 'mbp',
    root: ROOT,
    mainClone: '/main',
    nxCacheFolder: '.nx/cache',
    times: { stepMs: {}, attempts: 1 },
    freeBytes: () => valueOp(free),
    runDirOf: (mark) => `/main/runs/${mark}`,
    breakerMs: 60_000,
  };
  return { r, git, exec: scripted, ports };
}

async function until(condition: () => boolean): Promise<void> {
  for (let turn = 0; turn < TURNS && !condition(); turn += 1) await Promise.resolve();
}

async function pass(rig: Rig, memory = newAheadMemory()) {
  const report = valueOf(await run(aheadPass(rig.ports, memory, rig.r.clock.now())));
  return { report, memory };
}

function events(rig: Rig, name: string): readonly unknown[] {
  return rig.r.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

function methods(rig: Rig): readonly string[] {
  return rig.git.calls.map((call) => call.method);
}

function noteText(issue: number, sha = MAIN): string {
  return aheadNoteText({
    sha,
    state: 'red',
    issue,
    branch: `issue-${String(issue)}`,
    at: new Date(Date.UTC(2026, 11, 23, 10, 0, 0)).toISOString(),
  });
}

function readyTree(issue: number, patch: Parameters<typeof fakeGit>[0] = {}) {
  const path = `${ROOT}/red-${String(issue)}`;
  const mark = aheadMarkOf('octo', 'mbp', Date.UTC(2026, 11, 23, 10, 0, 0));
  return {
    worktrees: [{ path, head: MAIN, branch: `issue-${String(issue)}` }],
    marks: { [path]: mark },
    instances: { [path]: INSTANCE },
    heads: { [path]: MAIN },
    gitFiles: { [`${path}::ahead-prepared`]: noteText(issue) },
    ...patch,
  };
}

function askOf(issue: number, records: WorktreeRecord[] = [], branch = `issue-${String(issue)}`) {
  return {
    state: 'red' as const,
    issue,
    branch,
    runId: SLOT_RUN,
    signal: { aborted: false },
    record: (worktree: WorktreeRecord) => {
      records.push(worktree);
      return valueOp(undefined);
    },
  };
}

describe('ahead pass: unit tests generated from this BDD description: Given a prepare ahead config, a candidate rig with a board of red items, a fake git, a fake heavy queue that tells whether a short lane is spare, a fake disk and a registry in memory, When the ahead pass runs and a claim later asks to adopt a tree, Then a count of 0 touches nothing, a spare lane and free disk make one tree for the top line with no tracker write and no run in the state, a busy lane or a low disk holds the pass before any board read, a full registry or a make in progress makes nothing, the sweep drops a tree that is too old, run by a slot, or off the list and a refused removal is only reported, the first pass finds the trees of this instance again after a restart, a failed or rate limited board read makes nothing, an item that was skipped or failed is not tried again before the maximum age, and adoption hands over a ready tree once, waits for a tree that is still made, and gives nothing for another state, another branch or a tree that fails its checks', () => {
  it('[ADAD-01] a count of 0, the code default, makes no board read, no git call and no exec call (valid)', async () => {
    const rig = rigOf({ config: DEFAULT_PREPARE_AHEAD });
    const { report } = await pass(rig);
    expect(report).toStrictEqual({ made: 0, dropped: 0, held: undefined });
    expect(rig.r.reads.count).toBe(0);
    expect(rig.git.calls).toHaveLength(0);
    expect(rig.exec.calls).toHaveLength(0);
  });

  it('[ADAD-02] a spare lane and free disk make one tree for the top line, the entry is ready, the pass says ahead-made and the tracker and the state get no write (valid)', async () => {
    const rig = rigOf();
    const before = JSON.stringify(rig.r.cell.get().slots.map((slot) => slot.run));
    const { report, memory } = await pass(rig);
    expect(report).toStrictEqual({ made: 1, dropped: 0, held: undefined });
    const entry = memory.entries.get(7);
    expect(entry).toMatchObject({
      status: 'ready',
      path: `${ROOT}/red-7`,
      sha: MAIN,
      branch: 'issue-7',
    });
    expect(events(rig, 'ahead-made')).toHaveLength(1);
    expect(rig.exec.calls).toHaveLength(4);
    expect(
      rig.r.tracker.calls.filter((call) => /post|label|ref|edit|delete/iu.test(call.method)),
    ).toStrictEqual([]);
    expect(JSON.stringify(rig.r.cell.get().slots.map((slot) => slot.run))).toBe(before);
    expect([...aheadPaths(memory)]).toStrictEqual([`${ROOT}/red-7`]);
  });

  it('[ADAD-03] no spare lane says ahead-held lane once, low disk says ahead-held disk, and neither reads the board (invalid)', async () => {
    const busy = rigOf({ spare: () => false });
    const memory = newAheadMemory();
    const first = await pass(busy, memory);
    await pass(busy, memory);
    expect(first.report.held).toBe('lane');
    expect(events(busy, 'ahead-held')).toStrictEqual([{ why: 'lane' }]);
    expect(busy.r.reads.count).toBe(0);
    const low = rigOf({ free: 0.5 * GB });
    const second = await pass(low);
    expect(second.report.held).toBe('disk');
    expect(events(low, 'ahead-held')).toStrictEqual([{ why: 'disk' }]);
    expect(low.r.reads.count).toBe(0);
    const none = rigOf({ free: undefined });
    expect((await pass(none)).report.made).toBe(1);
  });

  it('[ADAD-04] a full registry makes no board read and no make (invalid)', async () => {
    const rig = rigOf({ config: { ...ON, count: 1 } });
    const memory = newAheadMemory();
    await pass(rig, memory);
    const reads = rig.r.reads.count;
    const calls = rig.git.calls.length;
    const second = await pass(rig, memory);
    expect(second.report.made).toBe(0);
    expect(rig.r.reads.count).toBe(reads);
    expect(rig.git.calls).toHaveLength(calls);
  });

  it('[ADAD-05] the sweep drops a tree that is too old, one a slot runs and one that left the list, and a refused removal says ahead-kept and leaves the registry (valid, exceptional)', async () => {
    const rig = rigOf({ git: readyTree(7), config: { ...ON, count: 1 } });
    const memory = newAheadMemory();
    memory.scanned = true;
    const mark = aheadMarkOf('octo', 'mbp', Date.UTC(2026, 11, 23, 10, 0, 0));
    const add = (issue: number, since: number): void => {
      memory.entries.set(issue, {
        issue,
        state: 'red',
        branch: `issue-${String(issue)}`,
        mark,
        since,
        status: 'ready',
        path: `${ROOT}/red-${String(issue)}`,
        sha: MAIN,
        urgent: false,
        flag: { aborted: false },
      });
    };
    add(7, rig.r.clock.now() - 181 * 60_000);
    const old = await pass(rig, memory);
    expect(old.report.dropped).toBe(1);
    expect(events(rig, 'ahead-dropped')).toHaveLength(1);
    expect(methods(rig)).toContain('removeWorktree');
    const running = rigOf({
      git: readyTree(7),
      seed: {
        state: sampleState({
          slots: [
            sampleSlot({ phase: 'running', run: sampleRun({ issue: 7 }) }),
            sampleSlot({ slot: 'mbp-worker-2', agentId: 'octo/mbp/mbp-worker-2' }),
          ],
        }),
      },
    });
    const second = newAheadMemory();
    second.scanned = true;
    second.entries.set(7, {
      ...memory.entries.get(7),
      issue: 7,
      state: 'red',
      branch: 'issue-7',
      mark,
      since: running.r.clock.now(),
      status: 'ready',
      path: `${ROOT}/red-7`,
      sha: MAIN,
      urgent: false,
      flag: { aborted: false },
    });
    expect((await pass(running, second)).report.dropped).toBe(1);
    const dirty = rigOf({ git: readyTree(7, { statuses: { [`${ROOT}/red-7`]: [' M a.ts'] } }) });
    const third = newAheadMemory();
    third.scanned = true;
    third.entries.set(7, {
      issue: 7,
      state: 'red',
      branch: 'issue-7',
      mark,
      since: dirty.r.clock.now() - 181 * 60_000,
      status: 'ready',
      path: `${ROOT}/red-7`,
      sha: MAIN,
      urgent: false,
      flag: { aborted: false },
    });
    const kept = await pass(dirty, third);
    expect(kept.report.dropped).toBe(0);
    expect(events(dirty, 'ahead-kept')).toHaveLength(1);
    expect(kept.memory.entries.has(7)).toBe(false);
  });

  it('[ADAD-06] the first pass finds the trees of this instance again: a tree with a note is ready, a tree with no note is dropped (valid)', async () => {
    const withNote = readyTree(7);
    const bare = readyTree(8);
    const rig = rigOf({
      config: { ...ON, count: 1 },
      git: {
        worktrees: [...withNote.worktrees, ...bare.worktrees],
        marks: { ...withNote.marks, ...bare.marks },
        instances: { ...withNote.instances, ...bare.instances },
        heads: { ...withNote.heads, ...bare.heads },
        gitFiles: withNote.gitFiles,
      },
    });
    const { report, memory } = await pass(rig);
    expect(report.dropped).toBe(1);
    expect(memory.entries.get(7)?.status).toBe('ready');
    expect(memory.entries.has(8)).toBe(false);
    expect(memory.scanned).toBe(true);
  });

  it('[ADAD-07] a failed board read makes nothing, and a rate limited read sets the next pass after the breaker time (exceptional)', async () => {
    const failed = rigOf({ seed: { failure: new PickError({ message: 'no board' }) } });
    const first = await pass(failed);
    expect(first.report.made).toBe(0);
    expect(events(failed, 'ahead-board-failed')).toHaveLength(1);
    expect(failed.git.calls.some((call) => call.method === 'addWorktree')).toBe(false);
    const limited = rigOf({
      seed: { failure: new GhRateLimitError({ message: 'slow down', transient: true }) },
    });
    const second = await pass(limited);
    expect(second.report.made).toBe(0);
    expect(second.memory.lastPassAt).toBe(limited.r.clock.now() + 60_000);
  });

  it('[ADAD-08] a pass never makes two trees at once: a second pass while one is made makes nothing (invalid)', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow: Exec = () =>
      op('gated-exec')(async () => {
        await gate;
        return Promise.resolve({ code: 0, stdout: '', stderr: '' });
      });
    const rig = rigOf({ exec: slow });
    const memory = newAheadMemory();
    const first = run(aheadPass(rig.ports, memory, rig.r.clock.now()));
    await until(() => memory.entries.get(7)?.status === 'making');
    expect(memory.entries.get(7)?.status).toBe('making');
    const second = valueOf(await run(aheadPass(rig.ports, memory, rig.r.clock.now())));
    expect(second.made).toBe(0);
    expect(memory.entries.size).toBe(1);
    release();
    expect(valueOf(await first).made).toBe(1);
  });

  it('[ADAD-09] adopting a ready entry hands the tree over, removes the entry and says ahead-adopted (valid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const records: WorktreeRecord[] = [];
    const taken = valueOf(await run(adoptFor(rig.ports, memory)(askOf(7, records))));
    expect(taken.kind).toBe('made');
    expect(memory.entries.has(7)).toBe(false);
    expect(records).toHaveLength(1);
    expect(events(rig, 'ahead-adopted')).toHaveLength(1);
    const again = valueOf(await run(adoptFor(rig.ports, memory)(askOf(7))));
    expect(again.kind).toBe('none');
  });

  it('[ADAD-10] adopting an entry that is still made waits for the make, marks it urgent while it waits, and then adopts (valid)', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow: Exec = () =>
      op('gated-exec')(async () => {
        await gate;
        return Promise.resolve({ code: 0, stdout: '', stderr: '' });
      });
    const rig = rigOf({ exec: slow });
    const memory = newAheadMemory();
    const making = run(aheadPass(rig.ports, memory, rig.r.clock.now()));
    await until(() => memory.entries.get(7)?.status === 'making');
    const adopting = run(adoptFor(rig.ports, memory)(askOf(7)));
    await until(() => memory.entries.get(7)?.urgent === true);
    expect(memory.entries.get(7)?.urgent).toBe(true);
    release();
    await making;
    expect(valueOf(await adopting).kind).toBe('made');
  });

  it('[ADAD-11] adopting with another state, no entry or another branch gives none, and another branch also drops the tree (invalid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const adopt = adoptFor(rig.ports, memory);
    expect(valueOf(await run(adopt({ ...askOf(7), state: 'green' }))).kind).toBe('none');
    expect(valueOf(await run(adopt(askOf(99)))).kind).toBe('none');
    expect(memory.entries.has(7)).toBe(true);
    const before = rig.git.calls.length;
    expect(valueOf(await run(adopt(askOf(7, [], 'other')))).kind).toBe('none');
    expect(memory.entries.has(7)).toBe(false);
    expect(rig.git.calls.length).toBeGreaterThan(before);
    expect(methods(rig)).toContain('removeWorktree');
  });

  it('[ADAD-12] a tree that fails its checks at adoption gives none, runs the drop and leaves no entry (exceptional)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const path = `${ROOT}/red-7`;
    const spoiled = fakeGit({ ...readyTree(7, { statuses: { [path]: ['?? stray.txt'] } }) });
    const ported = { ...rig.ports, git: spoiled };
    const taken = valueOf(await run(adoptFor(ported, memory)(askOf(7))));
    expect(taken.kind).toBe('none');
    expect(memory.entries.has(7)).toBe(false);
    expect(spoiled.calls.some((call) => call.method === 'markWorktree')).toBe(false);
    expect(events(rig, 'ahead-adopt-refused')).toHaveLength(1);
    expect(events(rig, 'ahead-kept')).toHaveLength(1);
  });

  it('[ADAD-13] a make that is skipped sets skipUntil, so the same item is not tried again before the maximum age (invalid)', async () => {
    const rig = rigOf({
      config: { ...ON, count: 1 },
      git: {
        changed: ['pnpm-lock.yaml'],
        remote: { 'origin/main': MAIN, 'issue-7': MOVED },
        branches: { 'issue-7': { sha: MAIN, ownCommits: 0, checkedOutAt: undefined } },
      },
    });
    const memory = newAheadMemory();
    const first = await pass(rig, memory);
    expect(first.report.made).toBe(0);
    expect(events(rig, 'ahead-skipped')).toHaveLength(1);
    expect(memory.skipUntil.get(7)).toBe(rig.r.clock.now() + 180 * 60_000);
    const second = await pass(rig, memory);
    expect(second.memory.entries.has(7)).toBe(false);
    expect(events(rig, 'ahead-skipped')).toHaveLength(1);
    const added = rig.git.calls
      .filter((call) => call.method === 'addWorktree')
      .map((call) => JSON.stringify(call.args));
    expect(added.some((text) => text.includes('red-7'))).toBe(false);
    expect(second.memory.entries.get(8)?.status).toBe('ready');
  });

  it('[ADAD-19] a pass with a parallel of 2 makes two trees in one pass, each with its own mark, and never more than the count (valid)', async () => {
    const rig = rigOf();
    const { report, memory } = await pass({ ...rig, ports: { ...rig.ports, parallel: 3 } });
    expect(report.made).toBe(2);
    const entries = [...memory.entries.values()];
    expect(entries.map((entry) => entry.status)).toStrictEqual(['ready', 'ready']);
    expect(new Set(entries.map((entry) => entry.mark)).size).toBe(2);
    expect(entries.map((entry) => entry.room?.sha)).toStrictEqual([MAIN, MAIN]);
  });

  it('[ADAD-20] an adopted tree brings the room note, so the claim can skip the steps that are still valid (valid)', async () => {
    const rig = rigOf();
    const { memory } = await pass(rig);
    const taken = valueOf(await run(adoptFor(rig.ports, memory)(askOf(7))));
    expect(taken.kind === 'made' ? taken.made.room?.sha : undefined).toBe(MAIN);
  });

  it('[ADAD-21] the ready buffer turns the ahead trees on, a size of 0 or a larger prepareAhead count keeps the old behaviour (valid, invalid)', () => {
    const readyBuffer = { ...DEFAULT_READY_BUFFER, size: 10, trees: 3 };
    expect(aheadPlanOf({ readyBuffer })).toMatchObject({
      config: { count: 3 },
      parallel: readyBuffer.parallel,
      fromPool: true,
    });
    expect(aheadPlanOf({})).toStrictEqual({
      config: DEFAULT_PREPARE_AHEAD,
      parallel: 1,
      fromPool: false,
    });
    expect(aheadPlanOf({ readyBuffer: { ...readyBuffer, size: 0 } }).config.count).toBe(0);
    const prepareAhead = { ...ON, count: 5 };
    expect(aheadPlanOf({ readyBuffer, prepareAhead })).toStrictEqual({
      config: prepareAhead,
      parallel: 1,
      fromPool: false,
    });
  });
});

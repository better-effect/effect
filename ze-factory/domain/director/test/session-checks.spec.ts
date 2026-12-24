import { describe, expect, it } from '@rstest/core';
import { ok, op, panic, run } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import {
  SESSION_CHECKS_MAX,
  serialLock,
  sessionCheckFiles,
  sessionCheckResultOf,
} from '@better-effect/zf-model';
import type { RunRecord, SlotRecord, WorktreeRecord } from '@better-effect/zf-model';
import type { Exec, ExecInput, LaneGroup } from '@better-effect/zf-ports';
import { memoryLanes } from '@better-effect/zf-heavy-queue';
import { GRAPH_FILE } from '@better-effect/zf-gates';
import { patchSlot } from '@better-effect/zf-state';
import {
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { Steps } from '../src/steps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import {
  SESSION_CHECK_POLL_MS,
  SESSION_CHECK_WAIT_MS,
  sessionChecksOf,
} from '../src/session-checks.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { TEXTS, drive } from './support/drive.ts';
import { quietSteps } from './support/quiet-steps.ts';
import type { TestDeps, TestOverrides } from './support/context.ts';

const TREE = '/clone/.worktrees/x';
const HOLD_MS = 5_000;
const WORKTREE: WorktreeRecord = {
  path: TREE,
  name: 'x',
  madeByThisRun: true,
  branch: 'issue-5',
  detached: false,
  scratch: false,
};
const GRAPH = JSON.stringify({
  nodes: {
    tools: { data: { targets: { 'changed-lint': { options: { command: 'node check/x.ts' } } } } },
  },
});
const CHANGED = '{"target":"changed-lint"}';

interface World {
  readonly c: WiringContext;
  readonly base: TestDeps;
  readonly calls: ExecInput[];
  readonly groups: LaneGroup[];
  readonly tick: () => void;
  readonly ask: (check: number, text: string) => Promise<void>;
  readonly verdictOf: (check: number) => string | undefined;
}

interface Seed {
  readonly enabled?: boolean | undefined;
  readonly run?: Partial<RunRecord>;
  readonly slot?: Partial<SlotRecord>;
  readonly holdMs?: number;
  readonly deps?: TestOverrides;
}

function worldOf(seed: Seed = {}): World {
  const base = testDeps({
    ...seed.deps,
    state: sampleState({
      slots: [
        sampleSlot({
          phase: 'running',
          run: sampleRun({ state: 'green', worktree: WORKTREE, ...seed.run }),
          ...seed.slot,
        }),
      ],
    }),
  });
  const calls: ExecInput[] = [];
  const groups: LaneGroup[] = [];
  const exec: Exec = (input) =>
    op('held-exec')(async (ctx) => {
      calls.push(input);
      if (seed.holdMs !== undefined) {
        await base.clock.sleep(seed.holdMs, { signal: ctx.signal });
      }
      return { code: 0, stdout: 'kernel\n', stderr: '' };
    });
  const enabled = 'enabled' in seed ? seed.enabled : true;
  const memory = newMemory();
  memory.spawn = (work) => ({ done: run(work), abort: () => undefined });
  const c: WiringContext = {
    plan: {
      ...base.plan,
      config: {
        ...sampleConfig(),
        ...(enabled === undefined ? {} : { sessionChecks: { enabled, width: 2, command: [] } }),
      },
    },
    deps: {
      ...base.deps,
      exec,
      lanes: (width, group) => {
        groups.push(group);
        return memoryLanes(width);
      },
    },
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory,
    commonDir: '/clone/.git',
  };
  const steps = sessionChecksOf(c);
  return {
    c,
    base,
    calls,
    groups,
    tick: () => {
      steps.sessionChecks?.();
    },
    ask: async (check, text) => {
      await run(base.files.runs.write(base.plan.mainClone, GRAPH_FILE, GRAPH));
      await run(base.files.runs.write(SAMPLE_RUN_DIR, sessionCheckFiles(check).request, text));
    },
    verdictOf: (check) => {
      const text = base.files.runFiles()[`${SAMPLE_RUN_DIR}/${sessionCheckFiles(check).result}`];
      return text === undefined ? undefined : sessionCheckResultOf(text)?.verdict;
    },
  };
}

async function polls(clock: FakeClock, count = 3): Promise<void> {
  for (let at = 0; at < count; at += 1) await clock.advance(SESSION_CHECK_POLL_MS);
}

async function moveOn(world: World): Promise<void> {
  await run(patchSlot(world.c.cell, SAMPLE_SLOT, (record) => ({ ...record, phase: 'finishing' })));
}

describe('session checks of the director: unit tests generated from this BDD description: Given a live run and request files in its run folder, When the loop ticks, Then with the door open each request of a red or green run is run once in the worktree of the run record, through the lanes of the group check, and gets a result and a log (SCD-01, SCD-02); with the door closed, in another stage, in a scratch worktree, in another phase and at a stop now nothing is read or run (SCD-03, SCD-04); a request that is not one of the three checks starts nothing and is refused (SCD-05), a link, a large file and the 13th check too (SCD-06); one run has one check at a time (SCD-07); a run that moves on stops its check, and a check with no lane in time is busy (SCD-08, SCD-09); a folder that cannot be listed ends no watch (SCD-10), the loop calls the step at each tick when it is there (SCD-11), and a request that is a link at the first look only is run (SCD-12)', () => {
  it('[SCD-01] a request of a green run is run in the worktree of the run and gets a result, a log and one event (valid)', async () => {
    const world = worldOf();
    await world.ask(1, CHANGED);
    world.tick();
    await polls(world.base.clock);
    await moveOn(world);
    await polls(world.base.clock);
    expect(world.calls.map((call) => [call.command, call.cwd])).toStrictEqual([['node', TREE]]);
    expect(world.groups).toStrictEqual(['check']);
    expect(world.verdictOf(1)).toBe('pass');
    const log = world.base.files.runFiles()[`${SAMPLE_RUN_DIR}/${sessionCheckFiles(1).log}`];
    expect(log).toContain('exit code: 0');
    expect(world.base.log.events.filter((event) => event.event === 'session-check')).toHaveLength(
      1,
    );
  });

  it('[SCD-02] a request is answered once, also after a second tick, a removed result and a new watch (valid)', async () => {
    const world = worldOf();
    await world.ask(1, CHANGED);
    world.tick();
    world.tick();
    await polls(world.base.clock);
    await run(world.base.files.runs.remove(`${SAMPLE_RUN_DIR}/${sessionCheckFiles(1).result}`));
    await moveOn(world);
    await polls(world.base.clock);
    await run(patchSlot(world.c.cell, SAMPLE_SLOT, (record) => ({ ...record, phase: 'running' })));
    world.tick();
    await polls(world.base.clock);
    await moveOn(world);
    await polls(world.base.clock);
    expect(world.calls).toHaveLength(1);
  });

  it('[SCD-03] a missing key and a closed door give the loop no step (invalid)', () => {
    for (const enabled of [undefined, false]) {
      expect(sessionChecksOf(worldOf({ enabled }).c)).toStrictEqual({});
    }
  });

  it('[SCD-04] another stage, a scratch worktree, no worktree, another phase, a job slot and a stop now read and run nothing (invalid)', async () => {
    const closed: readonly Seed[] = [
      { run: { state: 'plan' } },
      { run: { state: 'code-review' } },
      { run: { worktree: { ...WORKTREE, scratch: true } } },
      { run: { worktree: null } },
      { slot: { phase: 'finishing' } },
      { slot: { phase: 'ordered' } },
      { slot: { role: 'sweep' } },
    ];
    for (const seed of closed) {
      const world = worldOf(seed);
      await world.ask(1, CHANGED);
      world.tick();
      await polls(world.base.clock);
      expect(world.calls).toStrictEqual([]);
      expect(world.verdictOf(1)).toBeUndefined();
    }
    const stopped = worldOf();
    await stopped.ask(1, CHANGED);
    stopped.c.memory.signal = { kind: 'now', by: undefined, reason: undefined, why: '' };
    stopped.tick();
    await polls(stopped.base.clock);
    expect(stopped.calls).toStrictEqual([]);
  });

  it('[SCD-05] a request that names another target, an option, a path, a folder or an environment starts nothing and is refused (invalid)', async () => {
    const world = worldOf();
    const hostile = [
      '{"target":"test","project":"cache"}',
      '{"target":"lint","project":"--fix"}',
      '{"target":"lint","project":"cache;id"}',
      '{"target":"lint","project":"../../other"}',
      '{"target":"lint","project":"cache","cwd":"/clone"}',
      '{"target":"lint","project":"cache","env":{"NODE_OPTIONS":"-r /x.js"}}',
      'not json',
    ];
    for (const [at, text] of hostile.entries()) await world.ask(at + 1, text);
    world.tick();
    await polls(world.base.clock, hostile.length * 2 + 2);
    await moveOn(world);
    await polls(world.base.clock);
    expect(world.calls).toStrictEqual([]);
    expect(hostile.map((_text, at) => world.verdictOf(at + 1))).toStrictEqual(
      hostile.map(() => 'refused'),
    );
  });

  it('[SCD-06] a link, a request over the size limit and a check over the cap are refused with no run (invalid, exceptional)', async () => {
    const link = `${SAMPLE_RUN_DIR}/${sessionCheckFiles(1).request}`;
    const world = worldOf({ deps: { special: { [link]: 'link' } } });
    await world.ask(1, CHANGED);
    await world.ask(2, `${CHANGED}${' '.repeat(2_000)}`);
    await world.ask(SESSION_CHECKS_MAX + 1, CHANGED);
    world.tick();
    await polls(world.base.clock, 7);
    await moveOn(world);
    await polls(world.base.clock);
    expect(world.calls).toStrictEqual([]);
    expect([1, 2, SESSION_CHECKS_MAX + 1].map(world.verdictOf)).toStrictEqual([
      'refused',
      'refused',
      'refused',
    ]);
  });

  it('[SCD-07] a second request of the run waits for the end of the first (valid)', async () => {
    const world = worldOf({ holdMs: HOLD_MS });
    await world.ask(1, CHANGED);
    await world.ask(2, CHANGED);
    world.tick();
    await polls(world.base.clock, 2);
    expect(world.calls).toHaveLength(1);
    await polls(world.base.clock, 8);
    expect(world.calls).toHaveLength(2);
    await moveOn(world);
    await polls(world.base.clock, 8);
  });

  it('[SCD-08] a run that moves on raises the stop flag of its running check (exceptional)', async () => {
    const world = worldOf({ holdMs: HOLD_MS });
    await world.ask(1, CHANGED);
    world.tick();
    await polls(world.base.clock, 2);
    expect(world.calls[0]?.abort?.aborted).toBe(false);
    await moveOn(world);
    expect(world.calls[0]?.abort?.aborted).toBe(true);
    await polls(world.base.clock, 8);
  });

  it('[SCD-09] a check that gets no lane in time is busy and runs nothing (exceptional)', async () => {
    const base = worldOf();
    const c: WiringContext = {
      ...base.c,
      deps: {
        ...base.c.deps,
        lanes: () => ({
          take: () => async () => Promise.resolve({ kind: 'ok', value: undefined }),
        }),
      },
    };
    await base.ask(1, CHANGED);
    sessionChecksOf(c).sessionChecks?.();
    await polls(base.base.clock, SESSION_CHECK_WAIT_MS / SESSION_CHECK_POLL_MS + 5);
    expect(base.calls).toStrictEqual([]);
    expect(base.verdictOf(1)).toBe('busy');
    await moveOn(base);
    await polls(base.base.clock);
  });

  it('[SCD-10] a run folder that cannot be listed is told once, and the watch goes on (exceptional)', async () => {
    const world = worldOf();
    let broken = true;
    const { runs } = world.base.files;
    const { list } = runs;
    runs.list = (dir) => {
      if (broken) return panic(new TypeError('no list'));
      return list(dir);
    };
    await world.ask(1, CHANGED);
    world.tick();
    await polls(world.base.clock);
    broken = false;
    await polls(world.base.clock);
    await moveOn(world);
    await polls(world.base.clock);
    expect(
      world.base.log.events.filter((event) => event.event === 'session-check-failed'),
    ).toHaveLength(1);
    expect(world.verdictOf(1)).toBe('pass');
  });

  it('[SCD-11] a tick of the loop calls the step when it is there (valid)', async () => {
    let ticks = 0;
    const parts = testDeps({ texts: TEXTS, steps: quietSteps() });
    const steps: Steps = {
      ...parts.steps,
      sessionChecks: () => {
        ticks += 1;
      },
    };
    const driven = drive({ ...parts, deps: { ...parts.deps, steps: () => steps } });
    expect(await driven.until(() => ticks > 1)).toBe(true);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[SCD-12] a request that has a second link at the first look, as the client makes it for a moment, is run at the next look (exceptional)', async () => {
    const world = worldOf();
    const { runs } = world.base.files;
    const { readSafe } = runs;
    let looks = 0;
    runs.readSafe = (dir, name, maxBytes) => {
      looks += 1;
      return looks === 1
        ? async () => Promise.resolve(ok({ kind: 'refused', why: 'link' }))
        : readSafe(dir, name, maxBytes);
    };
    await world.ask(1, CHANGED);
    world.tick();
    await polls(world.base.clock);
    expect(world.verdictOf(1)).toBe('pass');
    expect(world.calls).toHaveLength(1);
    await moveOn(world);
    await polls(world.base.clock);
  });
});

import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { runIDOf, serialLock } from '@better-effect/zf-model';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, fakeLog, sampleKnowledge, sampleState } from '@better-effect/zf-testkit';
import type { EarlierRule, RunStanding, TidyNote } from '@better-effect/zf-worktrees';
import {
  EARLIER_QUIET_MS,
  earlierRuleOf,
  foreignOf,
  heldQuietOf,
  runRootsOf,
} from '../src/earlier-names.ts';
import { DAY_MS } from '../src/housekeeping.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { cleanupPortsOf } from '../src/wiring-housekeeping.ts';
import { pruneAtStart } from '../src/wiring-leftovers.ts';
import type { StartPruneInput } from '../src/wiring-leftovers.ts';
import { testDeps, testHeavy } from './support/context.ts';

const RUNS = '/main/.git/runs';
const OLD_RUNS = '/main/.git/old-runs';
const LAST = Date.UTC(2026, 11, 21, 10, 0, 0);
const OWNER = 'octo/mac/';
const MARK = `${OWNER}w-1@20261221T100000Z`;
const WHY = 'its mark names another login or machine, or is no run id';
const answer = <A>(value: A): Op<A> => op('answer')(async () => Promise.resolve(value));
const seedOf = (...runs: readonly string[]): Readonly<Record<string, string>> =>
  Object.fromEntries(runs.map((each) => [`${each}/run-id`, 'x']));

async function quietAt(files: ReturnType<typeof memoryFolder>, now: number): Promise<boolean> {
  const rule = earlierRuleOf({ files, roots: [RUNS, OLD_RUNS], now: () => now });
  const result = await run(rule.isQuiet(OWNER));
  return result.kind === 'ok' && result.value;
}

function foreignInput(
  text: string | undefined,
  patch: { readonly quiet?: boolean; readonly standing?: RunStanding } = {},
) {
  return {
    owner: 'octo/new-mac/',
    instance: 'inst-new',
    earlier: { isQuiet: () => answer(patch.quiet ?? true) },
    standing: () => answer(patch.standing ?? 'ended'),
    read: () => answer(text),
  };
}

const ROOT = '/main/.worktrees';

function pruneInput(
  git: ReturnType<typeof fakeGit>,
  log: ReturnType<typeof fakeLog>,
  notes: TidyNote[],
): StartPruneInput {
  return {
    git,
    lock: serialLock(),
    log,
    state: sampleState({ slots: [], login: 'octo', machine: 'new-mac' }),
    instance: 'inst-new',
    standing: () => answer<RunStanding>('ended'),
    root: ROOT,
    legacyRoot: '/main/.git/scratch',
    note: (note) => notes.push(note),
    sinkOf: () => ({
      fileOf: () => answer<string | undefined>(undefined),
      seal: () => answer(false),
      discard: () => answer(undefined),
    }),
  };
}

function wiringOf(base: ReturnType<typeof testDeps>): WiringContext {
  return {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

async function reasonOf(input: Parameters<typeof foreignOf>[0]): Promise<unknown> {
  const result = await run(foreignOf(input, '/admin'));
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('earlier names: unit tests generated from this BDD description: Given the run folders of this clone and a mark with another login or machine name, When the cleanup asks whether the name is out of use, Then it is quiet only when this clone holds runs of the name and the newest one started two days ago or earlier, and a read that fails or a name with no run is never quiet', () => {
  it('[EAN-01] the name is quiet at two days after its newest run in any run root, and not one millisecond before (valid, invalid)', async () => {
    const files = memoryFolder(
      seedOf(`${OLD_RUNS}/${OWNER}w-2@20261220T100000Z`, `${RUNS}/${MARK}`),
    );
    expect(await quietAt(files, LAST + EARLIER_QUIET_MS)).toBe(true);
    expect(await quietAt(files, LAST + EARLIER_QUIET_MS - 1)).toBe(false);
    const second = memoryFolder(
      seedOf(`${RUNS}/${OWNER}w-2@20261220T100000Z`, `${OLD_RUNS}/${MARK}`),
    );
    expect(await quietAt(second, LAST + EARLIER_QUIET_MS)).toBe(true);
    expect(await quietAt(second, LAST + EARLIER_QUIET_MS - 1)).toBe(false);
  });

  it('[EAN-02] a name with no run folder, only folders without a time, or a run from the future is not quiet, and a folder without a time beside a run does not count (near miss)', async () => {
    const late = LAST + 10 * EARLIER_QUIET_MS;
    expect(
      await quietAt(memoryFolder(seedOf(`${RUNS}/octo/other/w-1@20261221T100000Z`)), late),
    ).toBe(false);
    expect(await quietAt(memoryFolder(seedOf(`${RUNS}/${OWNER}notes`)), late)).toBe(false);
    expect(await quietAt(memoryFolder(seedOf(`${RUNS}/${MARK}`)), LAST - 1)).toBe(false);
    expect(
      await quietAt(memoryFolder(seedOf(`${RUNS}/${MARK}`)), LAST - 2 * EARLIER_QUIET_MS),
    ).toBe(false);
    const mixed = memoryFolder(seedOf(`${RUNS}/${MARK}`, `${RUNS}/${OWNER}notes`));
    expect(await quietAt(mixed, LAST + EARLIER_QUIET_MS)).toBe(true);
  });

  it('[EAN-03] a read of a run root that fails is not quiet, and a run root that does not exist counts as empty (exceptional)', async () => {
    const files = memoryFolder(
      seedOf(`${RUNS}/${MARK}`, `${OLD_RUNS}/${OWNER}w-2@20261220T100000Z`),
    );
    files.failNext('list');
    expect(await quietAt(files, LAST + EARLIER_QUIET_MS)).toBe(false);
    expect(await quietAt(files, LAST + EARLIER_QUIET_MS)).toBe(true);
  });

  it('[EAN-04] an earlier mark is not foreign only when its name is quiet and its run has ended (valid, invalid)', async () => {
    const text = `${MARK}\ninst-old\n`;
    expect(await reasonOf(foreignInput(text))).toBeUndefined();
    expect(await reasonOf(foreignInput(text, { quiet: false }))).toBe(WHY);
    expect(await reasonOf(foreignInput(text, { standing: 'unknown' }))).toBe(WHY);
    expect(await reasonOf(foreignInput(text, { standing: 'live' }))).toBe(WHY);
    expect(await reasonOf({ ...foreignInput(text), earlier: undefined })).toBe(WHY);
  });

  it('[EAN-05] a missing mark, a mark with no instance, a text that is no run id and our own name with another instance keep their reasons (near miss)', async () => {
    expect(await reasonOf(foreignInput(undefined))).toBe('it has no run mark');
    expect(await reasonOf(foreignInput(`${MARK}\n`))).toBe(WHY);
    expect(await reasonOf(foreignInput('octo/mac\ninst-old\n'))).toBe(WHY);
    expect(await reasonOf(foreignInput('octo/new-mac/w-1@20261221T100000Z\ninst-old\n'))).toBe(
      'its mark names another runner instance',
    );
  });

  it('[EAN-06] the held answer is read again after a minute and when the clock goes back (valid)', async () => {
    let now = 1000;
    let asked = 0;
    const rule: EarlierRule = {
      isQuiet: () => {
        asked += 1;
        return answer(true);
      },
    };
    const held = heldQuietOf(rule, () => now);
    const ask = async (at: number): Promise<number> => {
      now = at;
      await run(held.isQuiet(OWNER));
      return asked;
    };
    expect(await ask(1000)).toBe(1);
    expect(await ask(60_999)).toBe(1);
    expect(await ask(61_000)).toBe(2);
    expect(await ask(500)).toBe(3);
  });

  it('[EAN-07] the run roots are the run folder of the config and each earlier one (valid)', () => {
    expect(
      runRootsOf('/main/.git', { scratchFolder: 'runs', earlierScratchFolders: ['old-runs'] }),
    ).toStrictEqual([RUNS, OLD_RUNS]);
  });

  it('[EAN-08] a prune with the rule removes the empty worktree of the earlier name once and logs it, and one with work stays with its real reason and gets no second judgement (valid, invalid)', async () => {
    const clean = `${ROOT}/red-12`;
    const dirty = `${ROOT}/red-13`;
    const git = fakeGit({
      worktrees: [clean, dirty].map((each) => ({
        path: each,
        head: 'a'.repeat(40),
        branch: undefined,
      })),
      marks: { [clean]: MARK, [dirty]: MARK },
      instances: { [clean]: 'inst-old', [dirty]: 'inst-old' },
      statuses: { [dirty]: [' M a.ts'] },
      ranges: { [`${clean} origin/main..HEAD`]: 0, [`${dirty} origin/main..HEAD`]: 0 },
    });
    const log = fakeLog();
    const notes: TidyNote[] = [];
    const base = pruneInput(git, log, notes);
    const without = await run(pruneAtStart(base));
    expect(without).toMatchObject({ kind: 'ok', value: { worktrees: 0 } });
    expect(notes.map((note) => note.why)).toStrictEqual([WHY, WHY]);
    notes.length = 0;
    const quiet: EarlierRule = { isQuiet: () => answer(true) };
    const held = await run(pruneAtStart({ ...base, earlier: quiet, extraKeep: new Set([clean]) }));
    expect(held).toMatchObject({ kind: 'ok', value: { worktrees: 0 } });
    expect(git.calls.filter((call) => call.method === 'removeWorktree')).toStrictEqual([]);
    notes.length = 0;
    const counts = await run(pruneAtStart({ ...base, earlier: quiet }));
    expect(counts).toMatchObject({ kind: 'ok', value: { worktrees: 1, scratch: 0 } });
    expect(notes.map((note) => [note.path, note.outcome])).toStrictEqual([
      [dirty, 'kept-dirty'],
      [clean, 'removed'],
    ]);
    expect(log.events.map((each) => each.event)).toStrictEqual(['leftover-worktree-removed']);
    expect(
      git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[clean, false]]);
  });

  it('[EAN-09] the ports of the cleanup give the worktree of a quiet earlier name to the pass, and keep the one of a name with a new run (valid, invalid)', async () => {
    const base = testDeps();
    const now = base.deps.clock.now();
    const mark = runIDOf('octo/mac/w-1', now - 5 * DAY_MS);
    const stamp = (time: number): string => runIDOf('a/b/c', time).split('@')[1] ?? '';
    const admin = '/clone/.git/worktrees/red-12';
    await run(base.deps.files.runs.write(admin, 'run-id', `${mark}\ninst-old\n`));
    const reasonWith = async (started: string): Promise<unknown> => {
      const c = wiringOf(base);
      const root = runRootsOf(c.commonDir, c.plan.config)[0] ?? '';
      const files = memoryFolder({
        [`${root}/${mark}/run-ended.json`]: `${mark}\n`,
        [`${root}/${OWNER}w-2@${started}/run-id`]: 'x',
      });
      const read = await run(cleanupPortsOf(c, files).foreign(admin));
      return read.kind === 'ok' ? read.value : read.kind;
    };
    expect(await reasonWith(stamp(now - 3 * DAY_MS))).toBeUndefined();
    expect(await reasonWith(stamp(now - DAY_MS))).toBe(WHY);
  });
});

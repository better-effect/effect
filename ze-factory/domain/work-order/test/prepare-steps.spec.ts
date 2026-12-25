import { fakeClock, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { OrderSpeedConfig, WorkOrder } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  sampleOrder,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import { workOrderProblems } from '../src/order-schema.ts';
import { writeOrder } from '../src/order-write.ts';
import { builtOrderTree, mergedTreePrepared } from '../src/order-tree-build.ts';
import {
  orderStepsOf,
  preparedText,
  requestStepsOf,
  scratchStepsOf,
} from '../src/prepare-steps.ts';
import type { RequestContext } from '../src/request-kinds.ts';

const TREE = '/main/.worktrees/code-review-12';
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const BUILD = 'pnpm nx run-many -t build -p lint,core';
const BARE: OrderSpeedConfig = { nextQuestionCacheMs: 0, upfrontScratch: true };
const SPEED: OrderSpeedConfig = {
  ...BARE,
  prepareSteps: { 'code-review': [], 'red-review': ['install', 'build-lint'] },
};

const WORKTREE: WorkOrder['worktree'] = {
  path: TREE,
  branch: null,
  detached: true,
  baseSha: 'c'.repeat(40),
};
const STEPS_FILE = `${SAMPLE_RUN_DIR}/tree-steps.json`;

function bed(codes: Readonly<Record<string, readonly number[]>> = {}, abortAt?: string) {
  const controller = stopper();
  const exec = scriptedExec(codes, {
    onCall: (input) => {
      if ([input.command, ...input.args].join(' ') === abortAt) controller.abort();
    },
  });
  const context: RequestContext = {
    tracker: fakeTracker(
      { repository: SAMPLE_REPOSITORY, login: 'octo', issues: [] },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    ),
    git: fakeGit({}),
    exec,
    files: memoryFolder(),
    privateDir: '/private/run',
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    questionQueue: 730,
    markerTexts: MARKER_TEXTS,
    rows: [],
    signal: controller.signal,
    now: () => SAMPLE_TIME,
    record: () => recorded(),
    orderSpeed: SPEED,
  };
  const order = { ...sampleOrder(), runDir: SAMPLE_RUN_DIR };
  const built = async (worktree: WorkOrder['worktree']) =>
    valueOf(await run(builtOrderTree(context, { ...order, worktree })));
  const merged = async () =>
    valueOf(
      await run(
        mergedTreePrepared(context, {
          path: TREE,
          runDir: SAMPLE_RUN_DIR,
          head: 'd'.repeat(40),
        }),
      ),
    );
  const write = async (steps?: readonly string[]) => {
    const placed = { ...order, worktree: WORKTREE };
    valueOf(await run(writeOrder(context.files, placed, undefined, steps)));
  };
  const build = async (steps?: readonly string[]) => {
    await write(steps);
    return built(WORKTREE);
  };
  const keys = (): readonly string[] =>
    exec.calls.map((call) => [call.command, ...call.args].join(' '));
  return { build, built, merged, write, keys, exec, files: context.files };
}

describe('prepare steps of a review: unit tests generated from this BDD description: Given the config key orderSpeed.prepareSteps, When the steps of an order or of a scratch worktree are read, Then a listed state gets its list, a scratch worktree always gets the install and the build, and another state gets every step (ADPT-01, ADPT-02); When the order names its worktree, Then the text says what is there (ADPT-03); and When a request runs in the worktree of an order that was not built, Then the runner installs and builds it once first (ADPT-04, ADPT-05), answers a failed install as an environment fault (ADPT-06) and ends on a stop (ADPT-07), and it repeats no step that the room of the pool had (ADPT-08), and the steps stand in a file of their own, so the order file keeps its old shape (ADPT-09), and a broken steps file means not built (ADPT-10)', () => {
  it('[ADPT-01] a listed state gets its own steps, and its scratch worktree also gets the install and the build (valid)', () => {
    expect(orderStepsOf(SPEED, 'code-review')).toStrictEqual([]);
    expect(scratchStepsOf(SPEED, 'code-review')).toStrictEqual(['install', 'build-lint']);
    expect(scratchStepsOf(SPEED, 'red-review')).toStrictEqual(['install', 'build-lint']);
  });

  it('[ADPT-02] another state, a config with no list and no config at all give no list, which means every step (invalid)', () => {
    expect(orderStepsOf(SPEED, 'green')).toBeUndefined();
    expect(scratchStepsOf(BARE, 'code-review')).toBeUndefined();
    expect(orderStepsOf(undefined, 'code-review')).toBeUndefined();
  });

  it('[ADPT-03] the text of the order says if the worktree is built and if its hooks are there (valid)', () => {
    expect(preparedText(undefined)).toBe('It is installed and built, and its hooks are installed.');
    expect(preparedText(['install', 'build-lint'])).toContain('hooks are not installed');
    expect(preparedText(['install'])).toContain('It is not installed and not built.');
    expect(preparedText([])).toContain('It is not installed and not built.');
  });

  it('[ADPT-04] the first run in an unbuilt worktree installs and builds it there, and the next run repeats no step (valid)', async () => {
    const b = bed();
    expect(await b.build([])).toStrictEqual({ kind: 'built' });
    expect(b.keys()).toStrictEqual([INSTALL, BUILD]);
    expect(b.exec.calls.every((call) => call.cwd === TREE)).toBe(true);
    expect(await b.build([])).toStrictEqual({ kind: 'built' });
    expect(b.keys()).toStrictEqual([INSTALL, BUILD]);
  });

  it('[ADPT-05] a worktree with every step, one that is built and an order with no worktree run nothing (invalid)', async () => {
    const b = bed();
    for (const steps of [undefined, ['install', 'build-lint']]) {
      expect(await b.build(steps)).toStrictEqual({ kind: 'built' });
    }
    await b.write([]);
    expect(await b.built(null)).toStrictEqual({ kind: 'built' });
    expect(b.keys()).toStrictEqual([]);
  });

  it('[ADPT-06] an install that fails refuses the run as an environment fault with its cause (exceptional)', async () => {
    const b = bed({ [INSTALL]: [1, 1, 1] });
    const out = await b.build([]);
    expect(out.kind === 'refused' ? out.why : '').toContain('an environment fault');
    expect(out.kind === 'refused' ? out.why : '').toContain(`prepare-failed: ${INSTALL}`);
    expect(b.keys()).not.toContain(BUILD);
  });

  it('[ADPT-07] a stop during the install ends as stopped and builds nothing (exceptional)', async () => {
    const b = bed({}, INSTALL);
    expect(await b.build([])).toStrictEqual({ kind: 'stopped' });
    expect(b.keys()).toStrictEqual([INSTALL]);
  });

  it('[ADPT-08] the steps that the room of the pool already had are not run again: with the install there only the build runs, once (valid)', async () => {
    const b = bed();
    expect(await b.build(['install'])).toStrictEqual({ kind: 'built' });
    expect(b.keys()).toStrictEqual([BUILD]);
    expect(await b.build(['install'])).toStrictEqual({ kind: 'built' });
    expect(b.keys()).toStrictEqual([BUILD]);
  });

  it('[ADPT-09] the order file holds no steps, so an older runner reads it, and an order with every step leaves no steps file (valid)', async () => {
    const b = bed();
    await b.write([]);
    const text = valueOf(await run(b.files.readText(`${SAMPLE_RUN_DIR}/work-order.json`)));
    const stored: unknown = JSON.parse(text ?? '');
    expect(stored).toMatchObject({ worktree: WORKTREE });
    expect(
      isRecord(stored) && isRecord(stored['worktree']) ? stored['worktree'] : {},
    ).toStrictEqual(WORKTREE);
    expect(workOrderProblems(stored)).toStrictEqual([]);
    expect(valueOf(await run(b.files.readText(STEPS_FILE)))).toBe('[]\n');
    await b.write();
    expect(valueOf(await run(b.files.exists(STEPS_FILE)))).toBe(false);
  });

  it('[ADPT-10] a steps file that is no list of texts counts as not built, so the runner builds (exceptional)', async () => {
    for (const text of ['no json', '{"a":1}', '[1]']) {
      const b = bed();
      await run(b.files.writeText(STEPS_FILE, text));
      expect(await b.built(WORKTREE)).toStrictEqual({ kind: 'built' });
      expect(b.keys()).toStrictEqual([INSTALL, BUILD]);
    }
  });

  it('[ADPT-11] after a merge of main the steps that the tree had run again, and a tree with no list gets them all (valid)', async () => {
    const some = bed();
    await some.write(['install']);
    expect(await some.merged()).toBeUndefined();
    expect(some.keys()).toStrictEqual([INSTALL]);
    const none = bed();
    await none.write([]);
    await none.merged();
    expect(none.keys()).toStrictEqual([]);
    const all = bed();
    await all.write();
    await all.merged();
    expect(all.keys()).toContain(INSTALL);
    expect(all.keys()).toContain(BUILD);
  });

  it('[ADPT-12] a prepare that fails or stops after a merge gives its text and no error (invalid, exceptional)', async () => {
    const failed = bed({ [INSTALL]: [1, 1, 1, 1] });
    await failed.write(['install']);
    expect(await failed.merged()).toContain('prepare-failed');
    const stopped = bed({}, INSTALL);
    await stopped.write(['install']);
    expect(await stopped.merged()).toBe('the prepare was stopped');
  });
});

describe('the prepare steps of a request: unit tests generated from this BDD description: Given a run-tests, run-target or scratch-worktree request, When the config names requestSteps, Then the tree gets the install, the build and the named steps, and the website sync only for a request that reads the website or lints a branch, and with no key the steps of the state stay (PRST-30 to PRST-32)', () => {
  const LEAN: OrderSpeedConfig = { ...BARE, requestSteps: ['install', 'build-lint'] };
  const BUILT = ['install', 'build-lint'];
  const SYNCED = [...BUILT, 'sync-website'];
  const LINT = { kind: 'run-target', project: 'tools', target: 'changed-lint' } as const;

  it('[PRST-30] a spec, a target and a changed-lint of a patch on main need no sync and no hooks (valid)', () => {
    for (const request of [
      { kind: 'run-tests', specs: ['packages/cli/test/a.spec.ts'] },
      { kind: 'run-target', project: 'cli', target: 'lint' },
      { ...LINT, base: 'origin/main', patch: 'diff --git a/packages/a.ts b/packages/a.ts\n' },
      { kind: 'scratch-worktree', base: 'origin/main' },
    ] as const) {
      expect(requestStepsOf(LEAN, request)).toStrictEqual(BUILT);
    }
  });

  it('[PRST-31] a request that reads the website and a changed-lint of a branch get the sync (valid)', () => {
    for (const request of [
      { kind: 'run-tests', specs: ['apps/website/test/a.spec.ts'] },
      { kind: 'run-target', project: 'website', target: 'lint' },
      { ...LINT, base: 'origin/main', patch: 'diff --git a/apps/website/a.ts b/apps/website/a.ts' },
      { ...LINT, base: 'issue-branch' },
      LINT,
    ] as const) {
      expect(requestStepsOf(LEAN, request)).toStrictEqual(SYNCED);
    }
  });

  it('[PRST-32] with no key the request names no steps of its own, and a list with no build still gets it (invalid, exceptional)', () => {
    const request = { kind: 'run-tests', specs: ['a.spec.ts'] } as const;
    expect(requestStepsOf(undefined, request)).toBeUndefined();
    expect(requestStepsOf(BARE, request)).toBeUndefined();
    expect(requestStepsOf({ ...BARE, requestSteps: [] }, request)).toStrictEqual(BUILT);
  });
});

import { fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GRAPH_FILE, HOOK_FILE, MODULES_FILE, slotRoomPathOf } from '@better-effect/zf-worktrees';
import { GitError, serialLock } from '@better-effect/zf-model';
import type { OrderSpeedConfig } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleOrder,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeGit, ScriptedExec } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { forgetPatchedBuild, patchedBuildBase, stepsKeptAfter } from '../src/patched-target.ts';
import { LINT_ASK } from '../src/measure-kit.ts';
import { listedScratches } from '../src/scratch-request.ts';
import { answerRequests } from '../src/input-requests.ts';
import type { Answered, InputRequest, RequestContext, RequestRun } from '../src/input-requests.ts';
import { roomScratchOf } from '../src/room-scratch.ts';
import { targetLogName } from '../src/run-rules.ts';

const ROOM = slotRoomPathOf('/main', '.worktrees', SAMPLE_SLOT);
const MAIN = 'c'.repeat(40);
const LIST = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;
const INPUTS = `${SAMPLE_RUN_DIR}/inputs`;
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const SHOW = 'pnpm nx show projects';
const TARGET = { kind: 'run-target', project: 'kernel', target: 'test' } as const;
const PATCH = 'diff --git a/x b/x\n';
const PATCHED: InputRequest = { ...TARGET, base: 'origin/main', patch: PATCH };

interface Seed {
  readonly speed?: OrderSpeedConfig;
  readonly codes?: Readonly<Record<string, readonly number[]>>;
}

interface Bed {
  readonly context: RequestContext;
  readonly files: MemoryFolder;
  readonly git: FakeGit;
  readonly exec: ScriptedExec;
  readonly runOf: (rounds: number) => RequestRun;
}

function bed(seed: Seed = {}): Bed {
  const files = memoryFolder();
  const controller = stopper();
  const exec = scriptedExec(seed.codes ?? {}, {
    stdout: { [SHOW]: 'kernel\ncore\n' },
    onCall: (input) => {
      const key = [input.command, ...input.args].join(' ');
      if (key === INSTALL) files.texts.set(`${input.cwd ?? ''}/${MODULES_FILE}`, 'layout');
      if (key === 'pnpm run prepare') files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
    },
  });
  const git = fakeGit({ head: MAIN, remote: { 'origin/main': MAIN, [MAIN]: MAIN } });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [sampleIssue({ number: 12, labels: ['stage:plan'], title: 'the item' })],
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const context: RequestContext = {
    tracker,
    git,
    exec,
    files,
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
    roomPrepareStages: [],
    ...(seed.speed === undefined ? {} : { orderSpeed: seed.speed }),
  };
  const order = sampleOrder({
    state: 'plan',
    runDir: SAMPLE_RUN_DIR,
    issue: { number: 12, title: 'the item', url: 'https://example.test/12' },
    pull: null,
    worktree: null,
  });
  const runOf = (rounds: number): RequestRun => ({
    order,
    rounds,
    pickPosted: true,
    claimed: sampleClaimed({ state: 'plan', issue: 12 }),
  });
  return { context, files, git, exec, runOf };
}

async function roomMade(b: Bed): Promise<void> {
  const target = {
    slot: SAMPLE_SLOT,
    state: 'plan' as const,
    issue: 12,
    branch: 'issue-12',
    runId: SAMPLE_RUN,
    runDir: SAMPLE_RUN_DIR,
  };
  valueOf(await run(roomScratchOf(b.context, target)));
}

async function answer(b: Bed, requests: readonly InputRequest[], rounds = 0): Promise<Answered> {
  return valueOf(await run(answerRequests(b.context, b.runOf(rounds), requests)));
}

function stuck(b: Bed): Bed {
  const applyPatch: FakeGit['applyPatch'] = (cwd, patch, reverse, whitespace) =>
    reverse === true
      ? op<{ errors: GitError }>('stuck-reverse')(async (ctx) =>
          Promise.resolve(ctx.fail(new GitError({ message: 'no reverse', args: [], stderr: 'x' }))),
        )
      : b.git.applyPatch(cwd, patch, reverse, whitespace);
  return { ...b, context: { ...b.context, git: { ...b.git, applyPatch } } };
}

const keys = (b: Bed): string[] => b.exec.calls.map((c) => [c.command, ...c.args].join(' '));
const text = (b: Bed, name: string): string => b.files.texts.get(`${INPUTS}/${name}`) ?? '';
const listed = (b: Bed): readonly unknown[] =>
  (b.files.texts.get(LIST) ?? '')
    .split('\n')
    .filter((line) => line !== '')
    .map((line): unknown => JSON.parse(line));
const preparedFlags = (b: Bed): readonly unknown[] =>
  listed(b).map((entry) =>
    typeof entry === 'object' && entry !== null && 'prepared' in entry ? entry.prepared : undefined,
  );

const runs = (b: Bed): readonly (string | undefined)[] =>
  b.exec.calls.filter((call) => call.args.includes('kernel:test')).map((call) => call.cwd);
const patches = (b: Bed): readonly (readonly unknown[])[] =>
  b.git.calls.filter((call) => call.method === 'applyPatch').map((call) => call.args);
const SHARED_CACHE = '/main/.nx/cache';
const cachesOf = (b: Bed, word: string): readonly (string | undefined)[] =>
  b.exec.calls
    .filter((call) => call.args.includes(word))
    .map((call) => call.env?.['NX_CACHE_DIRECTORY']);
const LOG = targetLogName(1, 1, 'kernel', 'test');

describe('patched target: unit tests generated from this BDD description: Given a plan order whose slot room stands at origin/main, When the model asks for a run-target request with a patch, Then the director runs the target with the patch in a scratch worktree of its own at the sha of origin/main and takes the patch out (PTG-01), lists that worktree as not prepared so the next request installs and builds it again (PTG-02), a request with no patch still runs in the slot room (PTG-03), a patch that does not apply runs nothing and says why (PTG-04), a sha of origin/main that cannot be read is refused (PTG-05), another base stays as it is (PTG-06), a path that the run did not list changes no record (PTG-07), the patch of a measurement goes in with no whitespace check (PTG-08), the patched target writes to an Nx cache of its own in the scratch worktree and not to the cache that the gates read (PTG-09), a target with no patch and each install keep the shared cache (PTG-10), and a patch that cannot be taken out marks its worktree as not usable, so the next request gets a new one (PTG-11, PTG-12), and a patch that names inputs/plan-proof.patch runs the target with the text of that input or is refused when the order has none (PTG-13)', () => {
  it('[PTG-01] the patched target runs outside the slot room, and the patch is applied and then taken out (valid)', async () => {
    const b = bed();
    await roomMade(b);
    const out = await answer(b, [PATCHED]);
    expect(out.kind).toBe('follow-up');
    expect(runs(b)).toHaveLength(1);
    const [tree = ROOM] = runs(b);
    expect(tree).not.toBe(ROOM);
    expect(b.exec.calls.some((call) => call.cwd === ROOM)).toBe(false);
    expect(patches(b).map((args) => [args[0], args[2] === true])).toStrictEqual([
      [tree, false],
      [tree, true],
    ]);
    expect(text(b, LOG)).toContain('with the patch of your request applied');
    expect(text(b, LOG)).toContain('exit code: 0');
  });

  it('[PTG-02] a second patched target uses the same worktree and installs it again first (valid)', async () => {
    const b = bed();
    await roomMade(b);
    await answer(b, [PATCHED]);
    expect(preparedFlags(b).at(-1)).toBe(false);
    await answer(b, [PATCHED], 1);
    expect(new Set(runs(b)).size).toBe(1);
    expect(runs(b)).toHaveLength(2);
    expect(keys(b).filter((key) => key === INSTALL)).toHaveLength(2);
  });

  it('[PTG-03] a target with no patch runs in the slot room (valid)', async () => {
    const b = bed();
    await roomMade(b);
    await answer(b, [{ ...TARGET, base: 'origin/main' }]);
    expect(runs(b)).toStrictEqual([ROOM]);
    expect(patches(b)).toStrictEqual([]);
  });

  it('[PTG-04] a patch that does not apply runs no target and the file says why (invalid)', async () => {
    const b = bed();
    await roomMade(b);
    b.git.failNext('applyPatch', 'patch failed', 'does not apply');
    await answer(b, [PATCHED]);
    expect(runs(b)).toStrictEqual([]);
    expect(text(b, LOG)).toContain('refused: the patch does not apply');
  });

  it('[PTG-05] a sha of origin/main that cannot be read refuses the request (exceptional)', async () => {
    const made = bed();
    await roomMade(made);
    const revParse: FakeGit['revParse'] = () =>
      op<{ errors: GitError }>('no-ref')(async (ctx) =>
        Promise.resolve(ctx.fail(new GitError({ message: 'no ref', args: [], stderr: 'no ref' }))),
      );
    const b = { ...made, context: { ...made.context, git: { ...made.git, revParse } } };
    await answer(b, [PATCHED]);
    expect(runs(b)).toStrictEqual([]);
    expect(text(b, LOG)).toContain('refused: origin/main cannot be read');
  });

  it('[PTG-06] origin/main becomes its sha and another base stays (valid)', async () => {
    const b = bed();
    const main = valueOf(await run(patchedBuildBase(b.context, 'origin/main')));
    expect(main).toBe(`sha:${MAIN}`);
    const branch = valueOf(await run(patchedBuildBase(b.context, 'issue-branch')));
    expect(branch).toBe('issue-branch');
  });

  it('[PTG-07] a path that the run did not list changes no record (exceptional)', async () => {
    const b = bed();
    await roomMade(b);
    const before = b.files.texts.get(LIST);
    valueOf(await run(forgetPatchedBuild(b.context, SAMPLE_RUN_DIR, '/elsewhere')));
    expect(b.files.texts.get(LIST)).toBe(before);
  });

  it('[PTG-08] the patch goes into the scratch worktree with no whitespace check, so the empty line at the end of a file that LINT_ASK recommends applies (valid)', async () => {
    const b = bed();
    await roomMade(b);
    expect(LINT_ASK).toContain('one new empty line at the end of each listed file');
    await answer(b, [PATCHED]);
    expect(patches(b)[0]?.slice(1)).toStrictEqual([PATCH, false, 'nowarn']);
  });

  it('[PTG-09] the patched target gets an Nx cache folder inside its scratch worktree and never the shared one (valid)', async () => {
    const b = bed();
    await roomMade(b);
    await answer(b, [PATCHED]);
    const [tree = ROOM] = runs(b);
    expect(cachesOf(b, 'kernel:test')).toStrictEqual([`${tree}/.nx/patched-cache`]);
    expect(tree).not.toBe('/main');
  });

  it('[PTG-10] a target with no patch and the install of a patched tree keep the shared cache, because neither runs patched code (valid)', async () => {
    const b = bed();
    await roomMade(b);
    await answer(b, [{ ...TARGET, base: 'origin/main' }, PATCHED]);
    expect(cachesOf(b, 'kernel:test')[0]).toBe(SHARED_CACHE);
    expect(new Set(cachesOf(b, 'install'))).toStrictEqual(new Set([SHARED_CACHE]));
  });

  it('[PTG-11] a reverse that fails lists the worktree as not usable, and the next request of either kind makes a new one (exceptional)', async () => {
    const tests: InputRequest = { kind: 'run-tests', specs: ['a.spec.ts'], patch: PATCH };
    for (const request of [PATCHED, tests]) {
      const b = stuck(bed());
      await answer(b, [request]);
      const list = valueOf(await run(listedScratches(b.files, SAMPLE_RUN_DIR)));
      expect(list.at(-1)).toMatchObject({ prepared: false, unusable: true });
      await answer(b, [request], 1);
      const trees = b.git.calls.filter((call) => call.method === 'addWorktree');
      expect(trees).toHaveLength(2);
    }
  });

  it('[PTG-12] the patch comes out with no whitespace check, and a list line with no unusable word or a wrong one still reads as usable (valid, invalid)', async () => {
    const b = bed();
    await roomMade(b);
    await answer(b, [PATCHED]);
    expect(patches(b)[1]?.slice(1)).toStrictEqual([PATCH, true, 'nowarn']);
    b.files.texts.set(
      LIST,
      `${JSON.stringify({ path: '/s', base: 'x', conflicts: [], prepared: true, unusable: 'yes' })}\n`,
    );
    expect(valueOf(await run(listedScratches(b.files, SAMPLE_RUN_DIR)))).toStrictEqual([
      { path: '/s', base: 'x', conflicts: [], prepared: true },
    ]);
  });

  it('[PTG-13] a target takes the patch of the plan by the path of the input, and with no such input nothing runs and the log says why (valid, invalid)', async () => {
    const named: InputRequest = { ...PATCHED, patch: 'inputs/plan-proof.patch' };
    const b = bed();
    b.files.texts.set(`${INPUTS}/plan-proof.patch`, PATCH);
    await answer(b, [named]);
    expect(runs(b)).toHaveLength(1);
    expect(patches(b)[0]?.slice(1)).toStrictEqual([PATCH, false, 'nowarn']);
    expect(text(b, LOG)).toContain('with the patch of your request applied');
    const missing = bed();
    await answer(missing, [named]);
    expect(runs(missing)).toStrictEqual([]);
    expect(text(missing, LOG)).toContain('refused: this order has no `inputs/plan-proof.patch`');
  });
});

describe('the prepare of a request tree: unit tests generated from this BDD description: Given a plan order and a config that names requestSteps and parallelRuns, When the model asks for runs, Then a tree is installed once and a patched target costs only a new build, a patch of a manifest costs the install again, a later request that reads the website adds only the sync, runs on different trees go at the same time and runs on one tree one after the other, and with no key every step runs again (PTG-20 to PTG-26), and with keepUntouchedBuild a patched target keeps the build when the patch changes no input of it (PTG-27 to PTG-29)', () => {
  const SPEED: OrderSpeedConfig = {
    nextQuestionCacheMs: 0,
    upfrontScratch: true,
    parallelRuns: true,
    requestSteps: ['install', 'build-lint'],
  };
  const BUILD = 'pnpm nx run-many -t build -p lint,core';
  const SYNC = 'pnpm nx run website:sync';
  const HOOKS = 'pnpm run prepare';
  const RUN = 'pnpm nx run kernel:test --output-style=static';
  const steps = (b: Bed): readonly string[] =>
    keys(b).filter((key) => [INSTALL, BUILD, SYNC, HOOKS, RUN].includes(key));

  it('[PTG-20] a second patched target builds again and does not install again (valid)', async () => {
    const b = bed({ speed: SPEED });
    await answer(b, [PATCHED]);
    await answer(b, [PATCHED], 1);
    expect(steps(b)).toStrictEqual([INSTALL, BUILD, RUN, BUILD, RUN]);
  });

  it('[PTG-21] with no requestSteps all four steps run before each patched target (invalid)', async () => {
    const b = bed();
    await answer(b, [PATCHED]);
    await answer(b, [PATCHED], 1);
    const round = [INSTALL, BUILD, SYNC, HOOKS, RUN];
    expect(steps(b)).toStrictEqual([...round, ...round]);
  });

  it('[PTG-22] a patch of a manifest and a patch with no file name keep no step, and another patch keeps all but the build (valid, exceptional)', () => {
    expect(
      stepsKeptAfter('diff --git a/packages/a/package.json b/packages/a/package.json\n'),
    ).toStrictEqual([]);
    expect(stepsKeptAfter('no diff')).toStrictEqual([]);
    expect(stepsKeptAfter(PATCH)).toStrictEqual(['install', 'sync-website', 'hooks']);
  });

  it('[PTG-23] a later request that reads the website adds the sync to a tree that is installed (valid)', async () => {
    const b = bed({ speed: SPEED });
    await answer(b, [{ ...TARGET, base: 'origin/main' }]);
    await answer(
      b,
      [{ kind: 'run-target', project: 'website', target: 'lint', base: 'origin/main' }],
      1,
    );
    expect(steps(b)).toStrictEqual([INSTALL, BUILD, RUN, SYNC]);
  });

  it('[PTG-24] a patched target and an unpatched one stand on two trees and are prepared at the same time, and the report files keep their order (valid)', async () => {
    const b = bed({ speed: SPEED });
    const out = await answer(b, [PATCHED, { ...TARGET, base: 'origin/main' }]);
    expect(steps(b).lastIndexOf(INSTALL)).toBeLessThan(steps(b).indexOf(RUN));
    expect(steps(b).filter((key) => key === INSTALL)).toHaveLength(2);
    const trees = b.git.calls.filter((call) => call.method === 'addWorktree');
    expect(new Set(trees.map((call) => JSON.stringify(call.args))).size).toBe(2);
    const names =
      out.kind === 'follow-up' && out.cause.kind === 'inputs'
        ? out.cause.files.map(({ name }) => name)
        : [];
    expect(names).toStrictEqual([LOG, targetLogName(1, 2, 'kernel', 'test')]);
  });

  it('[PTG-25] two patched targets of one answer never share the tree at the same time (valid)', async () => {
    const b = bed({ speed: SPEED });
    await answer(b, [PATCHED, PATCHED]);
    expect(patches(b).map((args) => args[2] === true)).toStrictEqual([false, true, false, true]);
    expect(steps(b)).toStrictEqual([INSTALL, BUILD, RUN, BUILD, RUN]);
  });

  it('[PTG-26] an install that fails on one tree refuses its request (exceptional)', async () => {
    const b = bed({ speed: SPEED, codes: { [INSTALL]: [1, 1, 1] } });
    const out = await answer(b, [PATCHED]);
    expect(out.kind).toBe('follow-up');
    expect(runs(b)).toStrictEqual([]);
    expect(text(b, LOG)).toContain('refused:');
  });

  const graphOf = (): string => {
    const node = (root: string): unknown => ({ data: { root } });
    return JSON.stringify({
      nodes: {
        lint: node('packages/lint'),
        core: node('packages/core'),
        kernel: node('packages/kernel'),
        cli: node('packages/cli'),
      },
      dependencies: { core: [{ target: 'kernel' }], cli: [{ target: 'core' }] },
    });
  };
  const patchOf = (file: string): InputRequest => ({
    ...TARGET,
    base: 'origin/main',
    patch: `diff --git a/${file} b/${file}\n`,
  });
  async function thrice(
    file: string,
    given: { readonly keep?: boolean; readonly graph?: boolean; readonly built?: string } = {},
  ): Promise<readonly string[]> {
    const b = bed({ speed: { ...SPEED, keepUntouchedBuild: given.keep ?? true } });
    const builtFiles = given.built === undefined ? [] : [given.built];
    const own = { ...b, context: { ...b.context, builtFiles } };
    await answer(own, [patchOf(file)]);
    const [tree = ''] = runs(own);
    if (given.graph !== false) own.files.texts.set(`${tree}/${GRAPH_FILE}`, graphOf());
    await answer(own, [patchOf(file)], 1);
    await answer(own, [patchOf(file)], 2);
    return steps(own);
  }
  const REBUILT = [INSTALL, BUILD, RUN, BUILD, RUN, BUILD, RUN];

  it('[PTG-27] with keepUntouchedBuild a patch that no build of lint or core reads keeps the build as soon as the tree has its project graph (valid)', async () => {
    const kept = [INSTALL, BUILD, RUN, BUILD, RUN, RUN];
    expect(await thrice('packages/cli/src/a.ts')).toStrictEqual(kept);
    expect(await thrice('packages/core/test/a.spec.ts')).toStrictEqual(kept);
  });

  it('[PTG-28] a patch of a project that lint or core reads, a patch of a file of no project and a run without the key build again (invalid)', async () => {
    expect(await thrice('packages/kernel/src/a.ts')).toStrictEqual(REBUILT);
    expect(await thrice('tsconfig.base.json')).toStrictEqual(REBUILT);
    expect(await thrice('packages/cli/src/a.ts', { keep: false })).toStrictEqual(REBUILT);
  });

  it('[PTG-29] with no project graph or with a missing built file the build runs again (exceptional)', async () => {
    const file = 'packages/cli/src/a.ts';
    expect(await thrice(file, { graph: false })).toStrictEqual(REBUILT);
    expect(await thrice(file, { built: 'packages/lint/dist/a.js' })).toStrictEqual(REBUILT);
  });
});

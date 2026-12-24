import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE, MODULES_FILE, slotRoomPathOf } from '@better-effect/zf-worktrees';
import { serialLock } from '@better-effect/zf-model';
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
import { forgetPatchedBuild, patchedBuildBase } from '../src/patched-target.ts';
import { LINT_ASK } from '../src/measure-kit.ts';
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
const LOG = targetLogName(1, 1, 'kernel', 'test');

describe('patched target: unit tests generated from this BDD description: Given a plan order whose slot room stands at origin/main, When the model asks for a run-target request with a patch, Then the director runs the target with the patch in a scratch worktree of its own at the sha of origin/main and takes the patch out (PTG-01), lists that worktree as not prepared so the next request installs and builds it again (PTG-02), a request with no patch still runs in the slot room (PTG-03), a patch that does not apply runs nothing and says why (PTG-04), a sha of origin/main that cannot be read is refused (PTG-05), another base stays as it is (PTG-06), a path that the run did not list changes no record (PTG-07), and the patch of a measurement goes in with no whitespace check (PTG-08)', () => {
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
    const b = bed();
    await roomMade(b);
    b.git.failNext('revParse', 'no ref', 'no ref');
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
});

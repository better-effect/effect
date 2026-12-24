import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE, MODULES_FILE, slotRoomPathOf } from '@better-effect/zf-worktrees';
import { serialLock } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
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
import type { ScriptedExec } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { answerRequests } from '../src/input-requests.ts';
import type { Answered, InputRequest, RequestContext, RequestRun } from '../src/input-requests.ts';
import { roomScratchOf } from '../src/room-scratch.ts';
import { targetLogName } from '../src/run-rules.ts';

const ROOM = slotRoomPathOf('/main', '.worktrees', SAMPLE_SLOT);
const MAIN = 'c'.repeat(40);
const LIST = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;
const INPUTS = `${SAMPLE_RUN_DIR}/inputs`;
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const PREPARE = [
  INSTALL,
  'pnpm nx run-many -t build -p lint',
  'pnpm nx run-many -t build -p core',
  'pnpm nx run website:sync',
  'pnpm run prepare',
];
const SHOW = 'pnpm nx show projects';
const RUN_TEST = 'pnpm nx run kernel:test --output-style=static';
const TARGET: InputRequest = { kind: 'run-target', project: 'kernel', target: 'test' };

interface Seed {
  readonly stages?: readonly WorkState[];
  readonly codes?: Readonly<Record<string, readonly number[]>>;
  readonly abortAt?: string;
}

interface Bed {
  readonly context: RequestContext;
  readonly files: MemoryFolder;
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
      if (key === seed.abortAt) controller.abort();
    },
  });
  const git = fakeGit({ head: MAIN, remote: { 'origin/main': MAIN } });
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
    roomPrepareStages: seed.stages ?? [],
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
  return { context, files, exec, runOf };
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

describe('lazy room prepare: unit tests generated from this BDD description: Given a plan order whose room was made at origin/main and not installed (the config list roomPrepareStages names no plan state), When the model asks for a run-target or run-tests request that runs in that room, Then the director installs and builds the room once with the prepare steps of a prepared stage before it runs the command, lists the room as prepared so a later request prepares nothing again, a request that only asks for the scratch worktree prepares nothing, a room already prepared at the start is not prepared again, a failed prepare answers with an environment fault of the agent-director and its cause and runs no target, and a stop during the prepare ends the answer as stopped', () => {
  it('[ADLZ-01] a run-target request in an unprepared room runs the five prepare steps in the room first, then the target, and lists the room as prepared (valid)', async () => {
    const b = bed();
    await roomMade(b);
    expect(keys(b)).toStrictEqual([]);
    const out = await answer(b, [TARGET]);
    expect(out.kind).toBe('follow-up');
    expect(keys(b)).toStrictEqual([...PREPARE, SHOW, RUN_TEST]);
    expect(b.exec.calls.every((call) => call.cwd === ROOM)).toBe(true);
    expect(text(b, targetLogName(1, 1, 'kernel', 'test'))).toContain('exit code: 0');
    expect(preparedFlags(b)).toStrictEqual([false, true]);
  });

  it('[ADLZ-02] a second run request of a later round finds the room prepared and runs no prepare step again (valid)', async () => {
    const b = bed();
    await roomMade(b);
    await answer(b, [TARGET]);
    await answer(b, [{ kind: 'run-target', project: 'kernel', target: 'lint' }], 1);
    expect(keys(b).filter((key) => key === INSTALL)).toHaveLength(1);
    expect(keys(b).at(-1)).toBe('pnpm nx run kernel:lint --output-style=static');
  });

  it('[ADLZ-03] a scratch-worktree request alone prepares nothing and names the room as not installed and not built (valid)', async () => {
    const b = bed();
    await roomMade(b);
    const out = await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]);
    expect(out.kind).toBe('follow-up');
    expect(keys(b)).toStrictEqual([]);
    expect(preparedFlags(b)).toStrictEqual([false]);
    const follow = out.kind === 'follow-up' ? (b.files.texts.get(out.path) ?? '') : '';
    expect(follow).toContain(
      `\`${ROOM}\`, detached at \`origin/main\`, not installed and not built (a \`run-tests\` or \`run-target\` request installs and builds it before its run).`,
    );
  });

  it('[ADLZ-04] a room prepared at the start because roomPrepareStages names plan is not prepared again by a run request (valid)', async () => {
    const b = bed({ stages: ['plan'] });
    await roomMade(b);
    await answer(b, [TARGET]);
    expect(keys(b)).toStrictEqual([...PREPARE, SHOW, RUN_TEST]);
  });

  it('[ADLZ-05] an install that fails three times answers with an environment fault of the agent-director and its cause, runs no target and keeps the room listed as not prepared (invalid)', async () => {
    const b = bed({ codes: { [INSTALL]: [1, 1, 1] } });
    await roomMade(b);
    const out = await answer(b, [TARGET]);
    expect(out.kind).toBe('follow-up');
    const log = text(b, targetLogName(1, 1, 'kernel', 'test'));
    expect(log).toContain('refused: ');
    expect(log).toContain('an environment fault of the agent-director, not a failing test');
    expect(log).toContain('prepare-failed');
    expect(keys(b)).not.toContain(SHOW);
    expect(keys(b)).not.toContain(RUN_TEST);
    expect(preparedFlags(b)).toStrictEqual([false]);
  });

  it('[ADLZ-06] a stop during the prepare ends the answer as stopped and runs no target (exceptional)', async () => {
    const b = bed({ abortAt: INSTALL });
    await roomMade(b);
    const out = await answer(b, [TARGET]);
    expect(out.kind).toBe('stopped');
    expect(keys(b)).not.toContain(RUN_TEST);
  });

  it('[ADLZ-07] a run-tests request in an unprepared room is prepared first too (exceptional)', async () => {
    const b = bed();
    await roomMade(b);
    await answer(b, [{ kind: 'run-tests', specs: ['packages/kernel/test/a.spec.ts'] }]);
    expect(keys(b).slice(0, PREPARE.length)).toStrictEqual(PREPARE);
    expect(preparedFlags(b)).toStrictEqual([false, true]);
  });
});

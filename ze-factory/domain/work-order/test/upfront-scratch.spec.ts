import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE } from '@better-effect/zf-worktrees';
import { serialLock } from '@better-effect/zf-model';
import {
  FAKE_SHA,
  fakeGit,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeGit, ScriptedExec, Stopper } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';
import { scratchOf } from '../src/scratch-request.ts';
import type { ScratchContext, ScratchTarget } from '../src/scratch-request.ts';
import {
  UPFRONT_BASE,
  UPFRONT_INDEX,
  UPFRONT_STATES,
  upfrontInputs,
} from '../src/upfront-scratch.ts';

const SCRATCH_ROOT = `/main/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}`;
const FIRST = `${SCRATCH_ROOT}/red-review-12-scratch`;
const SECOND = `${SCRATCH_ROOT}/red-review-12-scratch-2`;
const LIST = `${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`;
const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline';
const TARGET: ScratchTarget = {
  slot: 'mbp-worker-1',
  state: 'red-review',
  issue: 12,
  branch: 'issue-12',
  runId: SAMPLE_RUN,
  runDir: SAMPLE_RUN_DIR,
};

interface Bed {
  readonly context: ScratchContext;
  readonly git: FakeGit;
  readonly exec: ScriptedExec;
  readonly files: MemoryFolder;
  readonly controller: Stopper;
}

function bed(
  seed: {
    readonly remote?: boolean;
    readonly codes?: Readonly<Record<string, readonly number[]>>;
    readonly abortAt?: number;
    readonly statuses?: Readonly<Record<string, readonly string[]>>;
  } = {},
): Bed {
  const files = memoryFolder();
  const controller = stopper();
  const exec = scriptedExec(seed.codes ?? {}, {
    onCall: (input, index) => {
      if (input.args.join(' ') === 'run prepare') {
        files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
      }
      if (index === seed.abortAt) controller.abort();
    },
  });
  const git = fakeGit({
    remote: seed.remote === false ? {} : { 'issue-12': 'c'.repeat(40) },
    ...(seed.statuses === undefined ? {} : { statuses: seed.statuses }),
  });
  const context: ScratchContext = {
    git,
    exec,
    files,
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    signal: controller.signal,
  };
  return { context, git, exec, files, controller };
}

const adds = (b: Bed): unknown[] =>
  b.git.calls.filter((call) => call.method === 'addWorktree').map((call) => call.args);

describe('upfront scratch worktree: unit tests generated from this BDD description: Given a review order whose issue branch may be on the remote, a fake git, exec and run folder, When the order is prepared, Then a branch on the remote gives a prepared scratch worktree of the issue branch under the scratch root of the run, listed in the scratch list of the run and named in an input file of the order, a missing branch, a failed prepare or a stop gives no input file, only the red review state asks for it, and a later request for the same base answers with the same folder with no new add and no new prepare while the folder holds no change (ADUS-07) Given a scratch list above the cap of the files of the runner, Then the list is not read and a new scratch worktree is made (ADUS-08).', () => {
  it('[ADUS-01] a branch on the remote: a detached scratch worktree at the remote branch is added, prepared with the five commands, listed, and named in the input file (valid)', async () => {
    const b = bed();
    const out = valueOf(await run(upfrontInputs(b.context, TARGET)));
    expect(adds(b)).toStrictEqual([
      [{ kind: 'detached', path: FIRST, commitish: 'origin/issue-12' }],
    ]);
    expect(b.exec.calls).toHaveLength(5);
    expect(b.exec.calls.every((call) => call.cwd === FIRST)).toBe(true);
    expect(b.files.texts.get(LIST)).toBe(
      `${JSON.stringify({ path: FIRST, base: UPFRONT_BASE, conflicts: [], prepared: true, sha: FAKE_SHA })}\n`,
    );
    expect(out.kind === 'measured' ? out.refs.map((ref) => ref.name) : []).toStrictEqual([
      UPFRONT_INDEX,
    ]);
    expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/inputs/${UPFRONT_INDEX}`)).toBe(
      `Your scratch worktree is \`${FIRST}\`, detached at \`issue-branch\`, installed and built. The agent-director made it before your order. The agent-director removes a scratch worktree at the end of the run, and first saves any change in it as a patch in the run folder. It keeps the room of your slot for the next order. A request \`scratch-worktree\` with the base \`issue-branch\` answers with this folder again while it holds no change.\n`,
    );
  });

  it('[ADUS-02] no branch on the remote: nothing is added, nothing is run, no input file is written (invalid)', async () => {
    const b = bed({ remote: false });
    const out = valueOf(await run(upfrontInputs(b.context, TARGET)));
    expect(out).toStrictEqual({ kind: 'measured', refs: [] });
    expect(adds(b)).toStrictEqual([]);
    expect(b.exec.calls).toHaveLength(0);
    expect(b.files.texts.has(LIST)).toBe(false);
  });

  it('[ADUS-03] a prepare that fails three times gives no input file and no list line, and the order goes on (invalid)', async () => {
    const b = bed({ codes: { [INSTALL]: [1, 1, 1] } });
    const out = valueOf(await run(upfrontInputs(b.context, TARGET)));
    expect(out).toStrictEqual({ kind: 'measured', refs: [] });
    expect(b.files.texts.has(LIST)).toBe(false);
    expect(b.files.texts.has(`${SAMPLE_RUN_DIR}/inputs/${UPFRONT_INDEX}`)).toBe(false);
  });

  it('[ADUS-04] a stop during the prepare ends as stopped and writes no input file (exceptional)', async () => {
    const b = bed({ abortAt: 1 });
    const out = valueOf(await run(upfrontInputs(b.context, TARGET)));
    expect(out).toStrictEqual({ kind: 'stopped' });
    expect(b.files.texts.has(`${SAMPLE_RUN_DIR}/inputs/${UPFRONT_INDEX}`)).toBe(false);
  });

  it('[ADUS-05] a later request for the same base answers with the same folder and costs no add and no prepare (valid)', async () => {
    const b = bed();
    valueOf(await run(upfrontInputs(b.context, TARGET)));
    const calls = b.exec.calls.length;
    const later = valueOf(await run(scratchOf(b.context, TARGET, UPFRONT_BASE)));
    expect(later.info?.path).toBe(FIRST);
    expect(adds(b)).toHaveLength(1);
    expect(b.exec.calls).toHaveLength(calls);
  });

  it('[ADUS-06] a later request after the folder was changed makes a new scratch worktree with the next suffix (exceptional)', async () => {
    const b = bed({ statuses: { [FIRST]: [' M packages/a/src/x.ts'] } });
    valueOf(await run(upfrontInputs(b.context, TARGET)));
    const later = valueOf(await run(scratchOf(b.context, TARGET, UPFRONT_BASE)));
    expect(later.info?.path).toBe(SECOND);
    expect(adds(b)).toHaveLength(2);
  });

  it('[ADUS-08] a scratch list above the cap of the files of the runner is not read: the request makes a new scratch worktree instead of reusing a listed one (exceptional)', async () => {
    const b = bed();
    valueOf(await run(upfrontInputs(b.context, TARGET)));
    const text = b.files.texts.get(LIST) ?? '';
    b.files.texts.set(LIST, `${text}${'x'.repeat(4_194_305)}`);
    const later = valueOf(await run(scratchOf(b.context, TARGET, UPFRONT_BASE)));
    expect(later.info?.path).toBe(SECOND);
    expect(adds(b)).toHaveLength(2);
  });

  it('[ADUS-07] only the red review state asks for the scratch worktree up front: the evidence of the runs is five asks in 24 review orders, and none in 71 plan reviews and 4 code reviews (valid)', () => {
    expect(UPFRONT_STATES).toStrictEqual(['red-review']);
  });
});

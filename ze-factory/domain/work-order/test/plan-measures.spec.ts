import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { HOOK_FILE, slotRoomPathOf } from '@better-effect/zf-worktrees';
import type { RunStanding } from '@better-effect/zf-worktrees';
import { LINT_ASK } from '../src/measure-kit.ts';
import { scratchOf } from '../src/scratch-request.ts';
import { serialLock } from '@better-effect/zf-model';
import { newKit } from '../src/order-kit.ts';
import { prepareOrder } from '../src/work-order.ts';
import type { PrepareContext } from '../src/order-build.ts';
import type { Prepared } from '../src/prepared.ts';
import type { ExecError, WorkState } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  sampleIssue,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN,
  SAMPLE_SLOT,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type { FakeGit, ScriptedExec, Stopper } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { comment, HEAD, MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';

const ISSUE = 12;
const SCRATCH = slotRoomPathOf('/main', '.worktrees', SAMPLE_SLOT);
const ISSUE_FILE = `${SAMPLE_RUN_DIR}/inputs/issue.md`;
const INPUTS = `${SAMPLE_RUN_DIR}/inputs`;
const BODY = [
  'Base: abc1234',
  '## 🛠️ How',
  '### packages/a/src/x.ts',
  '### packages/a/src/created.ts (new)',
  '### packages/a/test/x.spec.ts',
].join('\n');
const BASE_KEY = `pnpm nx run tools-plan-base-check:run --output-style=static --args=--file ${ISSUE_FILE}`;
const SOURCE_KEY = `node --conditions=@better-effect/source /main/packages/tools/plan-base-check/src/main.ts --guide /main/ai-sdlc/common-knowledge/planning/plan-sections.md --cwd ${SCRATCH} --file ${ISSUE_FILE}`;
const LINT_KEY = 'pnpm nx run tools:changed-lint --output-style=static';
const APPEND_KEY =
  'sh -c for f in "$@"; do printf "\\n" >> "$f"; done sh packages/a/src/x.ts packages/a/test/x.spec.ts';
const RESTORED = ['packages/a/src/x.ts', 'packages/a/test/x.spec.ts'];

function restores(b: Bed): readonly (readonly unknown[])[] {
  return b.git.calls.filter((call) => call.method === 'restorePaths').map((call) => call.args);
}
const PREPARE = [
  'pnpm install --frozen-lockfile --prefer-offline',
  'pnpm nx run-many -t build -p lint,core',
  'pnpm nx run website:sync',
  'pnpm run prepare',
];

interface Seed {
  readonly catalog?: string;
  readonly scopes?: readonly string[];
  readonly state?: WorkState;
  readonly body?: string;
  readonly codes?: Readonly<Record<string, readonly number[]>>;
  readonly stdout?: Readonly<Record<string, string>>;
  readonly errors?: Readonly<Record<string, readonly ExecError['reason'][]>>;
  readonly present?: readonly string[];
  readonly restoreFails?: string;
  readonly restoreFailTimes?: number;
  readonly abortAt?: string;
  readonly roomPrepareStages?: readonly WorkState[];
}

interface Bed {
  readonly context: PrepareContext;
  readonly git: FakeGit;
  readonly exec: ScriptedExec;
  readonly files: MemoryFolder;
  readonly controller: Stopper;
}

const ended = (): Op<RunStanding> => op('ended')(async () => Promise.resolve<RunStanding>('ended'));

function failRestores(git: FakeGit, seed: Pick<Seed, 'restoreFails' | 'restoreFailTimes'>): void {
  if (seed.restoreFails === undefined) return;
  for (let at = 0; at < (seed.restoreFailTimes ?? 2); at += 1) {
    git.failNext('restorePaths', seed.restoreFails);
  }
}

function scopeConfig(seed: Seed) {
  return {
    files: { 'origin/main:labels.md': seed.catalog ?? '' },
    scopes: seed.scopes ?? [],
    options: seed.catalog === undefined ? {} : { labelsFile: 'labels.md' },
  };
}
function bed(seed: Seed = {}): Bed {
  const scope = scopeConfig(seed);
  const state = seed.state ?? 'plan';
  const present = seed.present ?? ['packages/a/src/x.ts', 'packages/a/test/x.spec.ts'];
  const files = memoryFolder();
  const controller = stopper();
  const exec = scriptedExec(seed.codes ?? {}, {
    stdout: {
      [BASE_KEY]: 'plan-base-check: no listed file changed on main since the plan base abc1234.',
      [SOURCE_KEY]: 'plan-base-check: no listed file changed on main since the plan base abc1234.',
      [LINT_KEY]: 'changed-lint: 2 files, 0 findings',
      ...seed.stdout,
    },
    errors: seed.errors ?? {},
    onCall: (input) => {
      const key = [input.command, ...input.args].join(' ');
      if (input.args[0] === 'install') {
        for (const path of present) files.texts.set(`${input.cwd ?? ''}/${path}`, 'text');
      }
      if (input.args.join(' ') === 'run prepare') {
        files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
      }
      if (key === seed.abortAt) controller.abort();
    },
  });
  const git = fakeGit({
    head: HEAD,
    remote: { 'origin/main': HEAD },
    files: scope.files,
  });
  failRestores(git, seed);
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [
        sampleIssue({
          number: ISSUE,
          labels: [`stage:${state}`, ...scope.scopes],
          body: seed.body ?? BODY,
        }),
      ],
      pulls: [],
      comments: {
        [ISSUE]: state === 'plan' ? [] : [comment(1, 'PLAN READY round=1 planner=a', 1)],
      },
    },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const context: PrepareContext = {
    tracker,
    git,
    exec,
    files,
    ...scope.options,
    layout: { folder: 'ai-sdlc', entry: 'AGENTS.md' },
    repository: SAMPLE_REPOSITORY,
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    questionQueue: 730,
    hostRules: [],
    base: { mainSha: 'f'.repeat(40), dirty: [], newerSelf: false },
    markerTexts: MARKER_TEXTS,
    rows: [{ key: 'r1', file: 'f', from: [state], to: 'closed', event: undefined }],
    slot: { agentId: 'octo/mbp/mbp-worker-1', model: 'claude-sonnet-5-5', vendor: 'claude' },
    lock: serialLock(),
    instance: 'inst-a',
    standing: () => ended(),
    signal: controller.signal,
    now: () => SAMPLE_TIME,
    record: () => recorded(),
    ...(seed.roomPrepareStages === undefined ? {} : { roomPrepareStages: seed.roomPrepareStages }),
  };
  return { context, git, exec, files, controller };
}

async function prepare(seed: Seed = {}): Promise<{ readonly b: Bed; readonly out: Prepared }> {
  const b = bed(seed);
  const claimed = sampleClaimed({ state: seed.state ?? 'plan', issue: ISSUE });
  return { b, out: valueOf(await run(prepareOrder(b.context, claimed))) };
}

const keys = (b: Bed): string[] => b.exec.calls.map((c) => [c.command, ...c.args].join(' '));
const text = (b: Bed, name: string): string => b.files.texts.get(`${INPUTS}/${name}`) ?? '';
const added = (b: Bed): number => b.git.calls.filter((c) => c.method === 'addWorktree').length;

describe('plan-measures: unit tests generated from this BDD description: Given a claimed plan or plan-review item with a saved issue body, a fake git, exec and run folder, When the order is prepared, Then the runner makes the scratch worktree at origin/main (and installs and builds it only when the config list roomPrepareStages is absent or names the state; otherwise the plan-base check runs from the main clone, changed-lint is not run, and the files say the room is not installed and not built), runs the plan-base check on the saved body and changed-lint on the existing files of the How section, writes each output with its command line and exit code, lists the files and the worktree in the inputs of the order, records a failed or impossible measurement without stopping the order, restores the files, and stops on an abort', () => {
  it('[ADPM-01] plan: four prepare commands, the base check, the append, changed-lint and the restore, all in the scratch worktree', async () => {
    const { b } = await prepare();
    expect(keys(b)).toStrictEqual([...PREPARE, BASE_KEY, APPEND_KEY, LINT_KEY]);
    expect(restores(b).map((args) => args[1])).toStrictEqual([RESTORED]);
    expect(b.exec.calls.slice(4).every((call) => call.cwd === SCRATCH)).toBe(true);
    expect(added(b)).toBe(1);
  });

  it('[ADPM-02] the base check file starts with the command line, the folder and the exit code, and holds the output', async () => {
    const { b } = await prepare();
    expect(text(b, 'plan-base-check.txt')).toBe(
      `$ NX_DAEMON=false pnpm nx run tools-plan-base-check:run --output-style=static --args="--file ${ISSUE_FILE}"\ncwd: ${SCRATCH}\nexit code: 0\n\nplan-base-check: no listed file changed on main since the plan base abc1234.\n`,
    );
  });

  it('[ADPM-03] the changed-lint file names the touched files and the restore, and holds the output', async () => {
    const { b } = await prepare();
    expect(text(b, 'changed-lint.txt')).toBe(
      `$ NX_DAEMON=false pnpm nx run tools:changed-lint --output-style=static\ncwd: ${SCRATCH}\nexit code: 0\nOne empty line was added to each of these 2 files: packages/a/src/x.ts, packages/a/test/x.spec.ts. The empty lines are removed again.\n\nchanged-lint: 2 files, 0 findings\n`,
    );
  });

  it('[ADPM-04] the index names the scratch worktree and the status of each measurement', async () => {
    const { b } = await prepare();
    expect(text(b, 'measurements.md')).toBe(
      `# Measurements of the agent-director\n\nScratch worktree: \`${SCRATCH}\`, detached at \`origin/main\`, installed and built. The commit of \`origin/main\` is \`${'c'.repeat(40)}\`: write this sha in the \`Base:\` line of a plan.\n\n- \`inputs/plan-base-check.txt\`: ran, exit code 0\n- \`inputs/changed-lint.txt\`: ran, exit code 0\n`,
    );
  });

  it('[ADPM-05] the order lists the three files after the saved inputs, names the worktree, and says to read them and to rerun only after a change of the plan text', async () => {
    const { out } = await prepare();
    const order = out.kind === 'ordered' ? out.order : undefined;
    expect(order?.inputs.slice(-3).map((item) => item.path)).toStrictEqual([
      `${INPUTS}/measurements.md`,
      `${INPUTS}/plan-base-check.txt`,
      `${INPUTS}/changed-lint.txt`,
    ]);
    expect(order?.inputs.at(-3)?.what).toBe(
      `The scratch worktree is \`${SCRATCH}\`, detached at \`origin/main\`, installed and built. It lists the measurements that the agent-director ran before your order and their status.`,
    );
  });

  it('[ADPM-06] the order text keeps measurement commands with the director, never --issue, and the sentence about the files', async () => {
    const { b } = await prepare();
    const order = b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`) ?? '';
    expect(order).toContain(
      'The director ran these measurements. Read the supplied reports. Ask for missing inputs instead of running checks.',
    );
    expect(order).toContain(
      'Do not call `gh`, also not through a command that calls it, such as `--issue` of the plan-base check.',
    );
  });

  it('[ADPM-07] plan-review runs the same measurements', async () => {
    const { b } = await prepare({ state: 'plan-review' });
    expect(keys(b).slice(4)).toStrictEqual([BASE_KEY, APPEND_KEY, LINT_KEY]);
  });

  it('[ADPM-08] a state that is neither plan nor plan-review makes no scratch worktree and writes no measurement', async () => {
    const { b } = await prepare({ state: 'decide' });
    expect(added(b)).toBe(0);
    expect(b.files.texts.has(`${INPUTS}/measurements.md`)).toBe(false);
  });

  it('[ADPM-09] the check prints no result line: the output is written as it is and no second command runs', async () => {
    const { b } = await prepare({
      stdout: { [BASE_KEY]: 'duplicate project names' },
      codes: { [BASE_KEY]: [1] },
    });
    expect(keys(b).slice(4, 6)).toStrictEqual([BASE_KEY, APPEND_KEY]);
    expect(text(b, 'plan-base-check.txt')).toBe(
      `$ NX_DAEMON=false pnpm nx run tools-plan-base-check:run --output-style=static --args="--file ${ISSUE_FILE}"\ncwd: ${SCRATCH}\nexit code: 1\n\nduplicate project names\n`,
    );
  });

  it('[ADPM-10] the check lists changed files and exits 1: the file records the code and the order is still made', async () => {
    const { b, out } = await prepare({
      stdout: { [BASE_KEY]: 'plan-base-check: 1 listed file changed on main' },
      codes: { [BASE_KEY]: [1] },
    });
    expect(text(b, 'plan-base-check.txt')).toContain('exit code: 1\n\nplan-base-check: 1 listed');
    expect(text(b, 'measurements.md')).toContain(
      '- `inputs/plan-base-check.txt`: ran, exit code 1',
    );
    expect(out.kind).toBe('ordered');
  });

  it('[ADPM-11] a base check that cannot start is written as not run with the error, and changed-lint still runs', async () => {
    const { b, out } = await prepare({
      errors: { [BASE_KEY]: ['not-installed'] },
    });
    expect(text(b, 'plan-base-check.txt')).toContain('exit code: none\n\nnot run: ');
    expect(text(b, 'measurements.md')).toContain(
      `- \`inputs/plan-base-check.txt\`: not run: fake not-installed: ${BASE_KEY}`,
    );
    expect(keys(b)).toContain(LINT_KEY);
    expect(out.kind).toBe('ordered');
  });

  it('[ADPM-12] changed-lint fails and the restore fails: both are written, the files stay named', async () => {
    const { b } = await prepare({
      codes: { [LINT_KEY]: [1] },
      restoreFails: 'fatal: cannot restore',
      stdout: { [LINT_KEY]: 'changed-lint: 2 files, 3 findings' },
    });
    const file = text(b, 'changed-lint.txt');
    expect(file).toContain('exit code: 1\nOne empty line was added to each of these 2 files');
    expect(file).toContain('The empty lines were not removed: fatal: cannot restore.');
    expect(file).toContain('changed-lint: 2 files, 3 findings');
  });

  it('[ADPM-27] a restore that fails once is tried again and the empty lines are removed, so the room is left clean (valid)', async () => {
    const { b } = await prepare({
      restoreFails: 'fatal: index busy',
      restoreFailTimes: 1,
      stdout: { [LINT_KEY]: 'changed-lint: 2 files, 0 findings' },
    });
    expect(restores(b)).toHaveLength(2);
    const file = text(b, 'changed-lint.txt');
    expect(file).toContain('The empty lines are removed again.');
    expect(file).not.toContain('were not removed');
  });

  it('[ADPM-28] a restore that works the first time is not repeated (valid, regression)', async () => {
    const { b } = await prepare({ stdout: { [LINT_KEY]: 'changed-lint: 2 files, 0 findings' } });
    expect(restores(b)).toHaveLength(1);
  });

  it('[ADPM-29] a restore that fails twice reports the second error and keeps the named files (exceptional)', async () => {
    const { b } = await prepare({ restoreFails: 'fatal: still busy', restoreFailTimes: 2 });
    expect(restores(b)).toHaveLength(2);
    expect(text(b, 'changed-lint.txt')).toContain(
      'The empty lines were not removed: fatal: still busy.',
    );
  });

  it('[ADPM-13] the empty lines cannot be added: changed-lint does not run, the restore does, the file says why', async () => {
    const { b } = await prepare({ codes: { [APPEND_KEY]: [1] } });
    expect(keys(b)).not.toContain(LINT_KEY);
    expect(restores(b)).toHaveLength(1);
    expect(
      text(b, 'changed-lint.txt').startsWith(
        `$ NX_DAEMON=false pnpm nx run tools:changed-lint --output-style=static\nexit code: none\nnot run: the empty lines were not added: ran, exit code 1\n`,
      ),
    ).toBe(true);
  });

  it('[ADPM-14] a plan that names no file, and a plan whose files are all new or gone, run no changed-lint', async () => {
    const none = await prepare({ body: 'Base: abc1234\nno how section' });
    expect(keys(none.b)).toStrictEqual([...PREPARE, BASE_KEY]);
    expect(text(none.b, 'changed-lint.txt')).toBe(
      '$ NX_DAEMON=false pnpm nx run tools:changed-lint --output-style=static\nexit code: none\nnot run: the How section of the plan names no existing file that the lint reads\n',
    );
    const gone = await prepare({ present: [] });
    expect(text(gone.b, 'changed-lint.txt')).toContain(
      'not run: no file that the How section of the plan names exists at origin/main',
    );
  });

  it('[ADPM-15] the install fails with no transient text and gets one attempt: nothing is measured, each file says why, and the order is still made', async () => {
    const { b, out } = await prepare({
      codes: { 'pnpm install --frozen-lockfile --prefer-offline': [1, 1, 1] },
    });
    expect(keys(b)).toHaveLength(1);
    expect(text(b, 'plan-base-check.txt')).toBe(
      `$ NX_DAEMON=false pnpm nx run tools-plan-base-check:run --output-style=static --args="--file ${ISSUE_FILE}"\nexit code: none\nnot run: no scratch worktree: prepare-failed: pnpm install --frozen-lockfile --prefer-offline; see ${SAMPLE_RUN_DIR}/logs/prepare-1.log\n`,
    );
    expect(text(b, 'measurements.md')).toContain(
      'No scratch worktree: prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
    );
    expect(out.kind).toBe('ordered');
  });

  it('[ADPM-16] an abort during the base check stops the order with no measurement file', async () => {
    const { b, out } = await prepare({ abortAt: BASE_KEY });
    expect(out.kind).toBe('stopped');
    expect(b.files.texts.has(`${INPUTS}/plan-base-check.txt`)).toBe(false);
  });

  it('[ADPM-17] an abort during changed-lint stops the order after the restore ran', async () => {
    const { b, out } = await prepare({ abortAt: LINT_KEY });
    expect(out.kind).toBe('stopped');
    expect(restores(b)).toHaveLength(1);
  });

  it('[ADPM-18] a later request for the scratch worktree on origin/main reuses the measured one', async () => {
    const { b } = await prepare();
    const target = {
      state: 'plan' as const,
      issue: ISSUE,
      branch: 'issue-12',
      runId: SAMPLE_RUN,
      runDir: SAMPLE_RUN_DIR,
    };
    const again = valueOf(await run(scratchOf(b.context, target, 'origin/main')));
    expect(again.info?.path).toBe(SCRATCH);
    expect(added(b)).toBe(1);
  });

  it('[ADPM-19] the base check and changed-lint run with the measure time of the context, and with 10 minutes when the context has none (valid, exceptional)', async () => {
    const fast = bed();
    const claimed = sampleClaimed({ state: 'plan', issue: ISSUE });
    valueOf(await run(prepareOrder({ ...fast.context, measureMs: 5000 }, claimed)));
    const measured = (b: Bed): (number | undefined)[] =>
      b.exec.calls
        .filter((call) => [BASE_KEY, LINT_KEY].includes([call.command, ...call.args].join(' ')))
        .map((call) => call.timeout);
    expect(measured(fast)).toStrictEqual([5000, 5000]);
    const normal = await prepare();
    expect(measured(normal.b)).toStrictEqual([600_000, 600_000]);
  });
  it('[ADPM-20] a plan with roomPrepareStages that has no plan: no prepare command, the room is ready, the base check runs from the main clone and changed-lint is not run (valid)', async () => {
    const { b, out } = await prepare({ roomPrepareStages: ['code-review'] });
    expect(keys(b)).toStrictEqual([SOURCE_KEY]);
    expect(b.exec.calls.every((call) => call.cwd === SCRATCH)).toBe(true);
    expect(added(b)).toBe(1);
    expect(text(b, 'plan-base-check.txt')).toContain(
      `$ ${SOURCE_KEY}\ncwd: ${SCRATCH}\nexit code: 0\n`,
    );
    expect(text(b, 'changed-lint.txt')).toBe(
      `$ NX_DAEMON=false pnpm nx run tools:changed-lint --output-style=static\nexit code: none\nnot run: the scratch room is not installed and not built\n${LINT_ASK}`,
    );
    expect(text(b, 'measurements.md')).toBe(
      `# Measurements of the agent-director\n\nScratch worktree: \`${SCRATCH}\`, detached at \`origin/main\`, not installed and not built (a \`run-tests\` or \`run-target\` request installs and builds it before its run). The commit of \`origin/main\` is \`${'c'.repeat(40)}\`: write this sha in the \`Base:\` line of a plan.\n\n- \`inputs/plan-base-check.txt\`: ran, exit code 0\n- \`inputs/changed-lint.txt\`: not run: the scratch room is not installed and not built\n`,
    );
    expect(out.kind).toBe('ordered');
  });

  it('[ADPM-21] plan-review with an empty roomPrepareStages list is not prepared either, and the order is still made (valid)', async () => {
    const { b, out } = await prepare({ state: 'plan-review', roomPrepareStages: [] });
    expect(keys(b)).toStrictEqual([SOURCE_KEY]);
    expect(out.kind).toBe('ordered');
  });

  it('[ADPM-22] a plan with roomPrepareStages that names plan is prepared as before (valid)', async () => {
    const { b } = await prepare({ roomPrepareStages: ['plan', 'plan-review'] });
    expect(keys(b)).toStrictEqual([...PREPARE, BASE_KEY, APPEND_KEY, LINT_KEY]);
  });

  it('[ADPM-23] with no roomPrepareStages in the context every state is prepared as today (exceptional)', async () => {
    const { b } = await prepare({ state: 'plan-review' });
    expect(keys(b).slice(0, PREPARE.length)).toStrictEqual(PREPARE);
  });

  it('[ADPM-24] an unprepared room whose base check cannot start still gets the file with the error, and the order is made (invalid)', async () => {
    const { b, out } = await prepare({
      roomPrepareStages: [],
      errors: { [SOURCE_KEY]: ['not-installed'] },
    });
    expect(text(b, 'plan-base-check.txt')).toContain('exit code: none\n\nnot run: ');
    expect(out.kind).toBe('ordered');
  });

  it('[ADPM-25] an abort during the base check of an unprepared room stops the order with no measurement file (exceptional)', async () => {
    const { b, out } = await prepare({ roomPrepareStages: [], abortAt: SOURCE_KEY });
    expect(out.kind).toBe('stopped');
    expect(b.files.texts.has(`${INPUTS}/plan-base-check.txt`)).toBe(false);
  });
  it('[ADPM-26] an unprepared room runs the configured planBase command with the main clone filled in, the room as its folder and the saved body last (valid)', async () => {
    const b = bed({ roomPrepareStages: [] });
    const claimed = sampleClaimed({ state: 'plan', issue: ISSUE });
    const planBase = ['node', '{mainClone}/tool.ts', '--cwd', '{mainClone}', '--file'];
    valueOf(await run(prepareOrder({ ...b.context, planBase }, claimed)));
    expect(keys(b)).toStrictEqual([`node /main/tool.ts --cwd ${SCRATCH} --file ${ISSUE_FILE}`]);
  });

  it('[ADPM-27] a plan review order lists the file of the plan proof, and a plan order does not (valid, invalid)', async () => {
    const review = await prepare({ state: 'plan-review' });
    expect(text(review.b, 'plan-proof.md')).toContain('none: no hand-off run of the plan');
    const { out } = review;
    const names = out.kind === 'ordered' ? out.order.inputs.map((item) => item.name) : [];
    expect(names).toContain('plan-proof.md');
    expect(text((await prepare()).b, 'plan-proof.md')).toBe('');
  });

  it('[ADPM-30] a base check that the ready buffer made ahead is not run again, and its file names the worktree and the issue file of the claim', async () => {
    const first = bed({ roomPrepareStages: [], stdout: { [SOURCE_KEY]: 'made ahead' } });
    const ahead = newKit(() => SAMPLE_TIME, 60_000);
    const claimed = sampleClaimed({ state: 'plan', issue: ISSUE });
    valueOf(await run(prepareOrder({ ...first.context, kit: ahead }, claimed)));
    const b = bed({ roomPrepareStages: [] });
    const kit = newKit(() => SAMPLE_TIME, 60_000, ahead.cells);
    const slot = 'mbp-worker-2';
    const runDir = `${SAMPLE_RUN_DIR}-2`;
    valueOf(await run(prepareOrder({ ...b.context, kit }, { ...claimed, slot, runDir })));
    expect(keys(b).filter((key) => key.includes('plan-base-check'))).toStrictEqual([]);
    const report = b.files.texts.get(`${runDir}/inputs/plan-base-check.txt`);
    expect(report).toContain('made ahead');
    expect(report).toContain(`${runDir}/inputs/issue.md`);
    expect(report).toContain(`cwd: ${slotRoomPathOf('/main', '.worktrees', slot)}`);
  });
});

describe('file scope report in plan orders', () => {
  const catalog = [
    '| scope:one | triage | 123abc | One | one/ |',
    '| scope:two | triage | 123abc | Two | two/ |',
  ].join('\n');
  const body = '## How\n### one/a.ts\n### two/b.md (new)\n## Why\n### elsewhere/ref.ts';
  it('includes new non-lintable files and ignores references outside How', async () => {
    const { b } = await prepare({
      state: 'plan-review',
      body,
      catalog,
      scopes: ['scope:one', 'scope:old'],
    });
    const report = text(b, 'measurements.md');
    expect(report).toContain('missing scope:two');
    expect(report).toContain('unexpected scope:old');
    expect(report).not.toContain('elsewhere');
  });
  it('shows a matching plan and distinguishes an unavailable catalog', async () => {
    const { b } = await prepare({ body, catalog, scopes: ['scope:one', 'scope:two'] });
    expect(text(b, 'measurements.md')).toContain('Scope labels match the planned files');
    const unavailable = await prepare({ body, catalog: '' });
    expect(text(unavailable.b, 'measurements.md')).toContain('Scope check unavailable');
  });
});

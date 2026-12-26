import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GeneratorConfig } from '@better-effect/zf-model';
import type { ChangedPath } from '@better-effect/zf-ports';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const AFTER = 'c'.repeat(40);
const CHANGE = { base: BASE, message: 'Edit the scope' };
const REPORT = 'packages/kernel/etc/kernel.api.md';
const SOURCE = ' M packages/kernel/src/scope.ts';
const WRITE = 'pnpm nx run kernel:api-report-write';
const LINT = '.oxlintrc.json';
const GENERATORS: readonly GeneratorConfig[] = [
  {
    when: '^packages/([a-z-]+)/src/',
    writes: 'packages/$1/etc/$1.api.md',
    command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
  },
  { when: '^packages/kernel/', writes: LINT, command: ['pnpm', 'run', 'gen:lint'] },
];
const [REPORT_ONLY] = GENERATORS;
const ONE = REPORT_ONLY === undefined ? [] : [REPORT_ONLY];

const PAGE_FOLDER = 'packages/kernel/docs/';
const PAGE = `${PAGE_FOLDER}scope.md`;
const NEW_PAGE = `${PAGE_FOLDER}new.md`;
const PAGES: readonly GeneratorConfig[] = [
  { when: '^packages/([a-z-]+)/src/', writes: 'packages/$1/docs/', command: WRITE.split(' ') },
];

interface Script {
  readonly status: readonly string[];
  readonly writes?: readonly string[];
  readonly output?: ExecRule['output'];
  readonly gateFails?: boolean;
  readonly generators?: readonly GeneratorConfig[];
  readonly exists?: readonly string[];
  readonly index?: readonly ChangedPath[];
  readonly ownCommit?: boolean;
  readonly failIndex?: boolean;
  readonly failRestore?: boolean;
  readonly failStatus?: boolean;
  readonly removed?: string[];
}

async function finished(script: Script): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: { head: BASE, status: script.status },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input' },
    localGates: {
      green: ['clean-tree', 'has-commits', ...(script.gateFails === true ? ['vocabulary'] : [])],
    },
    rules: [
      { match: WRITE.split(' '), ...(script.output ? { output: script.output } : {}) },
      ...(script.gateFails === true
        ? [
            {
              match: ['pnpm', 'nx', 'run-many'],
              output: { code: 1, stdout: 'Failed tasks:\n\n- tools:vocabulary' },
            },
          ]
        : []),
      { match: ['node'] },
      { match: ['pnpm'] },
    ],
  };
  const base = finishBench(seed);
  await prepareFiles(base, {
    ...seed,
    resultText: JSON.stringify({ ...base.input.result, change: CHANGE }),
  });
  const ran = (): boolean => commandsOf(base).includes(WRITE);
  const committed = (): boolean => base.git.calls.some((call) => call.method === 'commitStaged');
  const { git } = base.deps;
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      ...(script.generators === undefined ? {} : { generators: script.generators }),
      files: {
        ...base.deps.files,
        remove: (file) => {
          script.removed?.push(file);
          return base.deps.files.remove(file);
        },
      },
      exists: (file) => async () =>
        Promise.resolve(
          ok((script.exists ?? [REPORT]).some((name) => file === `${WORKTREE}/${name}`)),
        ),
      git: {
        ...git,
        status: () => async () => {
          if (script.failStatus === true && ran()) {
            return Promise.resolve(err(new GitError({ message: 'boom', args: [], stderr: '' })));
          }
          const written = ran() ? (script.writes ?? []) : [];
          return Promise.resolve(ok(committed() ? [] : [...script.status, ...written]));
        },
        restoreUnstaged: (cwd, paths) =>
          script.failRestore === true
            ? async () =>
                Promise.resolve(err(new GitError({ message: 'boom', args: [], stderr: '' })))
            : git.restoreUnstaged(cwd, paths),
        stagedPaths: () => async () =>
          Promise.resolve(
            script.failIndex === true
              ? err(new GitError({ message: 'boom', args: [], stderr: '' }))
              : ok(ran() ? (script.index ?? []) : []),
          ),
        head: () => async () =>
          Promise.resolve(ok(committed() || (script.ownCommit === true && ran()) ? AFTER : BASE)),
      },
    },
  };
  await runFinish(bench);
  return bench;
}

function commandsOf(bench: Pick<FinishBench, 'exec'>): readonly string[] {
  return bench.exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

function stagedOf(bench: FinishBench): readonly unknown[] {
  return bench.git.calls.filter((call) => call.method === 'stagePaths').map((call) => call.args[1]);
}

function restoredOf(bench: FinishBench): readonly unknown[] {
  return bench.git.calls
    .filter((call) => call.method === 'restoreUnstaged')
    .map((call) => call.args[1]);
}

function commitsOf(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

describe('generated files of a change: unit tests generated from this BDD description: Given a config with generators and a change of the worktree, When the director commits the change, Then it runs the generator of a changed source and stages the file that it wrote with the change (PGN-01), stages nothing more when the file did not change (PGN-02), runs nothing for a change that no generator reads, for a file that the package does not have and with no generators (PGN-03, PGN-04, PGN-05), commits and logs when a generator fails (PGN-06), and ends the run when git cannot be read after the generator (PGN-07), brings back the output of a failed generator, tells the model why and stages only the output of the good one (PGN-08, PGN-09), and ends the run when that output cannot be brought back (PGN-10), and makes no commit when the index holds a file that is no edit, no upkeep file and no output, when a file of it is no plain file, or when the head moved (PGN-11, PGN-12), and a gate that fails after a failed generator names both in its findings (PGN-13)', () => {
  it('[PGN-01] a changed source gets its new report in the same commit, only the listed output is staged, and the generator waits in the heavy queue as an upkeep job (valid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`, '?? packages/kernel/temp/kernel.api.md'],
      generators: ONE,
    });
    expect(commandsOf(bench).filter((words) => words === WRITE)).toHaveLength(1);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [REPORT]]);
    expect(bench.queued.map((job) => job.kind)).toStrictEqual(['upkeep']);
    expect(commitsOf(bench)).toBe(1);
    expect(bench.log.events.find((event) => event.event === 'generated')?.detail).toStrictEqual({
      files: [REPORT],
    });
  });

  it('[PGN-02] a report that is still right stages nothing more (valid)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE });
    expect(commandsOf(bench)).toContain(WRITE);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts']]);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-03] a change that no generator reads runs no generator (invalid)', async () => {
    const bench = await finished({ status: [' M docs/a.md'], generators: ONE });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-04] a package with no report file runs no generator (invalid)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE, exists: [] });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-05] with no generators in the config the commit is as before (valid)', async () => {
    const bench = await finished({ status: [SOURCE] });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-06] a generator that fails is logged with its first lines, and the change is committed (exceptional)', async () => {
    const bench = await finished({
      status: [SOURCE],
      generators: ONE,
      output: { code: 1, stderr: 'scope.ts(3,1): error TS2322' },
    });
    expect(commitsOf(bench)).toBe(1);
    expect(
      bench.log.events.find((event) => event.event === 'generate-failed')?.detail,
    ).toStrictEqual({ command: WRITE, why: 'scope.ts(3,1): error TS2322' });
  });

  it('[PGN-07] a worktree that cannot be read after the generator ends the run with no commit (exceptional)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE, failStatus: true });
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-08] the half written output of a generator that failed or ran too long is brought back and not staged, and the next follow-up names the command and its text (invalid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`],
      generators: ONE,
      output: { code: 1, stderr: 'scope.ts(3,1): error TS2322' },
    });
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts']]);
    expect(restoredOf(bench)).toStrictEqual([[REPORT]]);
    expect(commitsOf(bench)).toBe(1);
    const said = bench.followUps.flatMap((each) => each.lines).join(' ');
    expect(said).toContain(WRITE);
    expect(said).toContain('error TS2322');
    expect(bench.log.events.some((event) => event.event === 'generated')).toBe(false);
  });

  it('[PGN-09] with one failed and one good generator only the output of the good one is staged (valid, invalid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`, ` M ${LINT}`],
      generators: GENERATORS,
      exists: [REPORT, LINT],
      output: { code: 1 },
    });
    expect(restoredOf(bench)).toStrictEqual([[REPORT]]);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [LINT]]);
  });

  it('[PGN-10] an output that cannot be brought back ends the run with no commit (exceptional)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`],
      generators: ONE,
      output: { code: 1 },
      failRestore: true,
    });
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-11] an index with the edited file and the output is committed, and an extra file, a link in the place of an edited file or a commit of the generator stops the run with no commit (valid, invalid)', async () => {
    const source = { path: 'packages/kernel/src/scope.ts', regular: true };
    const report = { path: REPORT, regular: true };
    const base = { status: [SOURCE], writes: [` M ${REPORT}`], generators: ONE };
    expect(commitsOf(await finished({ ...base, index: [report, source] }))).toBe(1);
    const extra = await finished({ ...base, index: [source, { path: '.env', regular: true }] });
    const linked = await finished({ ...base, index: [{ ...source, regular: false }, report] });
    const moved = await finished({ ...base, index: [source, report], ownCommit: true });
    for (const bench of [extra, linked, moved]) {
      expect(commitsOf(bench)).toBe(0);
      expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body).toContain(
        'worktree-changed-outside-director',
      );
    }
    expect(extra.log.events.find((event) => event.event === 'index-changed')?.detail).toStrictEqual(
      { files: ['.env'], count: 1, moved: false },
    );
  });

  it('[PGN-12] an index that cannot be read ends the run with no commit (exceptional)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE, failIndex: true });
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-13] a gate that fails after a failed generator lists the generator as a finding of the follow-up, because the follow-up file holds the findings only (invalid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      generators: ONE,
      output: { code: 1, stderr: 'boom' },
      gateFails: true,
    });
    const findings = bench.followUps[0]?.gate?.findings ?? [];
    expect(bench.followUps[0]?.gate?.name).toBe('vocabulary');
    expect(findings.at(-1)?.what).toContain(WRITE);
    expect(findings).toHaveLength(2);
  });
  it('[PGN-14] a generator that writes a folder gets each changed and each new file of that folder staged and committed, and a file outside it is not an output (valid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${PAGE}`, `?? ${NEW_PAGE}`, ' M packages/kernel/docs-old/a.md'],
      generators: PAGES,
      exists: [PAGE_FOLDER],
      index: [
        { path: 'packages/kernel/src/scope.ts', regular: true },
        { path: PAGE, regular: true },
        { path: NEW_PAGE, regular: true },
      ],
    });
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [PAGE, NEW_PAGE]]);
    expect(commitsOf(bench)).toBe(1);
    expect(bench.log.events.find((event) => event.event === 'generated')?.detail).toStrictEqual({
      files: [PAGE, NEW_PAGE],
    });
  });

  it('[PGN-15] a folder that does not exist runs no generator (invalid)', async () => {
    const bench = await finished({ status: [SOURCE], generators: PAGES, exists: [] });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-16] a generator of a folder that fails brings the changed files back, removes the new ones, and the change is committed (exceptional)', async () => {
    const removed: string[] = [];
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${PAGE}`, `?? ${NEW_PAGE}`],
      removed,
      generators: PAGES,
      exists: [PAGE_FOLDER],
      output: { code: 1 },
    });
    expect(restoredOf(bench)).toStrictEqual([[PAGE]]);
    expect(removed).toStrictEqual([`${WORKTREE}/${NEW_PAGE}`]);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-17] a generator with two outputs runs one time when only one of them exists, both are staged and committed, and a third file that it wrote is not (valid, invalid)', async () => {
    const guide = 'docs/guide.md';
    const summary = 'docs/guide.txt';
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${guide}`, `?? ${summary}`, ' M docs/other.md'],
      generators: [
        { when: '^packages/kernel/src/', writes: [guide, summary], command: WRITE.split(' ') },
      ],
      exists: [guide],
      index: [
        { path: 'packages/kernel/src/scope.ts', regular: true },
        { path: guide, regular: true },
        { path: summary, regular: true },
      ],
    });
    expect(commandsOf(bench).filter((words) => words === WRITE)).toHaveLength(1);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [guide, summary]]);
    expect(commitsOf(bench)).toBe(1);
  });
});

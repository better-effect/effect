import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { REPORTS_MESSAGE, REPORTS_WRITTEN_NOTE } from '../src/finish-gate-reports.ts';
import { NO_CHANGE_TEXT } from '../src/proposal-edit.ts';

const BASE = 'b'.repeat(40);
const HEADS = [BASE, 'c'.repeat(40), 'd'.repeat(40)];
const CHANGE = { base: BASE, message: 'Edit the scope' };
const SOURCE = ' M packages/kernel/src/scope.ts';
const KERNEL = 'packages/kernel/etc/kernel.api.md';
const CLI = 'packages/cli/etc/cli.api.md';
const AFFECTED = ['pnpm', 'nx', 'affected', '-t', 'api-report'];
const STALE = {
  code: 1,
  stdout:
    '> nx run cli:api-report\n\ncli.api.md is not up to date\n\nFailed tasks:\n\n- cli:api-report',
};
const GENERATORS = [
  {
    when: '^packages/([a-z][a-z-]*)/src/',
    repairs: '^([a-z][a-z-]*):api-report$',
    writes: 'packages/$1/etc/$1.api.md',
    command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
  },
];

interface Script {
  readonly status?: readonly string[];
  readonly branch?: string;
  readonly gate?: ExecRule['outputs'];
  readonly writer?: ExecRule['output'];
  readonly stale?: readonly string[];
  readonly effects?: FinishSeed['effects'];
  readonly noChange?: boolean;
  readonly foreignHead?: boolean;
}

const writeOf = (project: string): string => `pnpm nx run ${project}:api-report-write`;

function commandsOf(bench: Pick<FinishBench, 'exec'>): readonly string[] {
  return bench.exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

function argsOf(bench: Pick<FinishBench, 'git'>, method: string): readonly unknown[] {
  return bench.git.calls.filter((call) => call.method === method).map((call) => call.args[1]);
}

function gateRuns(bench: FinishBench): number {
  return commandsOf(bench).filter((words) => words.startsWith(AFFECTED.join(' '))).length;
}

function proposalOf(bench: FinishBench) {
  return bench.cell.get().slots[0]?.run?.proposal;
}

function saidBy(bench: FinishBench): string {
  return bench.followUps.flatMap((each) => each.lines).join(' ');
}

async function finished(script: Script): Promise<FinishBench> {
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: { head: BASE, status: script.status ?? [], diff: script.branch ?? '' },
    ...(script.noChange === true
      ? { effects: GREEN_HANDOFF, result: { outcome: 'handed-off', verification: 'pnpm test' } }
      : { effects: [], noReleaseReason: true, result: { outcome: 'needs-input' } }),
    localGates: { green: ['clean-tree', 'has-commits', 'api-report'] },
    rules: [
      { match: AFFECTED, outputs: script.gate ?? [{}] },
      { match: ['pnpm', 'nx', 'run'], output: script.writer ?? {} },
    ],
  };
  const base = finishBench(seed);
  const change = script.noChange === true ? {} : { change: CHANGE };
  await prepareFiles(
    base,
    { ...seed, resultText: JSON.stringify({ ...base.input.result, ...change }) },
    GREEN_READY_BODIES,
  );
  const { git } = base.deps;
  const commits = (): number => argsOf(base, 'commitStaged').length;
  const written = (): readonly string[] =>
    (script.stale ?? []).filter((file) => {
      const ran = commandsOf(base).includes(writeOf(file.split('/')[1] ?? ''));
      const staged = argsOf(base, 'stagePaths').flat().includes(file);
      return ran && !(staged && commits() > 0);
    });
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      generators: GENERATORS,
      exists: (file) => async () =>
        Promise.resolve(ok([KERNEL, CLI].some((name) => file === `${WORKTREE}/${name}`))),
      git: {
        ...git,
        status: () => async () =>
          Promise.resolve(
            ok([
              ...(commits() === 0 ? (script.status ?? []) : []),
              ...written().map((file) => ` M ${file}`),
            ]),
          ),
        head: () => async () =>
          Promise.resolve(
            ok(
              script.foreignHead === true && commandsOf(base).includes(writeOf('cli'))
                ? 'e'.repeat(40)
                : (HEADS[commits()] ?? BASE),
            ),
          ),
        countCommits: (cwd, range) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : git.countCommits(cwd, range),
      },
    },
  };
  await runFinish(bench);
  return bench;
}

describe('stale API reports: unit tests generated from this BDD description: Given a code run whose branch or gate holds a stale API report, When the director checks the result, Then a change with no edited file gets the report of a source that is committed on the branch (GRP-01) and is refused when no report changes (GRP-02), a failed api-report gate makes the director write the reports that it names, commit them and run the gates once more (GRP-03), one time only (GRP-04) and with no commit when the generator fails or writes nothing (GRP-05), a result with no change gets the new commit in a follow-up (GRP-06), a moved head stops the run (GRP-07), and a failed build runs no writer of a report (GRP-08)', () => {
  it('[GRP-01] a change with no edited file writes the stale report of a source of the branch and commits it (valid)', async () => {
    const bench = await finished({ branch: 'packages/kernel/src/scope.ts\n', stale: [KERNEL] });
    expect(argsOf(bench, 'diff')).toContain('origin/main...HEAD');
    expect(argsOf(bench, 'stagePaths')).toStrictEqual([[KERNEL]]);
    expect(argsOf(bench, 'commitStaged')).toStrictEqual([CHANGE.message]);
    expect(proposalOf(bench)).toMatchObject({ base: BASE, head: HEADS[1], verified: true });
    expect(saidBy(bench)).not.toContain(NO_CHANGE_TEXT);
  });

  it('[GRP-02] a change with no edited file and no stale report is refused, and a failed generator is named beside it (invalid)', async () => {
    const branch = 'packages/kernel/src/scope.ts\n';
    const right = await finished({ branch });
    expect(argsOf(right, 'commitStaged')).toHaveLength(0);
    expect(saidBy(right)).toContain(NO_CHANGE_TEXT);
    const broken = await finished({ branch, writer: { code: 1, stderr: 'error TS2322' } });
    expect(argsOf(broken, 'commitStaged')).toHaveLength(0);
    expect(saidBy(broken)).toContain('error TS2322');
  });

  it('[GRP-03] a failed gate names a package that the change did not touch: its report is written, committed on top, and the gates pass on the new head (valid)', async () => {
    const bench = await finished({ status: [SOURCE], gate: [STALE, {}], stale: [CLI] });
    expect(gateRuns(bench)).toBe(2);
    expect(argsOf(bench, 'commitStaged')).toStrictEqual([CHANGE.message, REPORTS_MESSAGE]);
    expect(argsOf(bench, 'stagePaths').at(-1)).toStrictEqual([CLI]);
    expect(proposalOf(bench)).toMatchObject({ base: BASE, head: HEADS[2], verified: true });
    expect(bench.followUps).toHaveLength(1);
    expect(bench.followUps[0]?.kind).toBe('verified');
    expect(saidBy(bench)).toContain(`${REPORTS_WRITTEN_NOTE} ${CLI}`);
  });

  it('[GRP-04] a gate that fails again after the reports are written goes to the model with the new head, and no third run starts (invalid)', async () => {
    const bench = await finished({ status: [SOURCE], gate: [STALE], stale: [CLI] });
    expect(gateRuns(bench)).toBe(2);
    expect(argsOf(bench, 'commitStaged')).toHaveLength(2);
    expect(bench.followUps[0]?.gate?.name).toBe('api-report');
    expect(saidBy(bench)).toContain(HEADS[2]);
    expect(proposalOf(bench)).toMatchObject({ head: HEADS[2], verified: false });
  });

  it('[GRP-05] a generator that fails or that changes no file makes no commit and no second gate run, and its text is a finding (invalid)', async () => {
    const same = await finished({ status: [SOURCE], gate: [STALE] });
    const broken = await finished({
      status: [SOURCE],
      gate: [STALE],
      stale: [CLI],
      writer: { code: 1, stderr: 'error TS2322' },
    });
    for (const bench of [same, broken]) {
      expect(gateRuns(bench)).toBe(1);
      expect(argsOf(bench, 'commitStaged')).toHaveLength(1);
      expect(bench.followUps[0]?.gate?.name).toBe('api-report');
    }
    const findings = broken.followUps[0]?.gate?.findings ?? [];
    expect(findings.some((found) => found.what.includes(writeOf('cli')))).toBe(true);
  });

  it('[GRP-06] a hand-off with no change is not pushed on a commit that the model does not know: the new head comes back in a follow-up (valid)', async () => {
    const bench = await finished({ noChange: true, gate: [STALE, {}], stale: [CLI] });
    expect(argsOf(bench, 'commitStaged')).toStrictEqual([REPORTS_MESSAGE]);
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(bench.followUps[0]?.kind).toBe('verified');
    expect(saidBy(bench)).toContain(HEADS[1]);
    expect(proposalOf(bench)).toMatchObject({ base: BASE, head: HEADS[1], verified: true });
  });

  it('[GRP-07] a head that moved while the generator ran stops the run with no second commit (exceptional)', async () => {
    const bench = await finished({
      status: [SOURCE],
      gate: [STALE, {}],
      stale: [CLI],
      foreignHead: true,
    });
    expect(argsOf(bench, 'commitStaged')).toHaveLength(1);
    expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body).toContain(
      'worktree-changed-outside-director',
    );
  });

  it('[GRP-08] a gate that fails on the build of a package runs no writer of a report (invalid)', async () => {
    const gate = [{ code: 1, stdout: 'Failed tasks:\n\n- cli:build' }];
    const bench = await finished({ status: [SOURCE], gate, stale: [CLI] });
    expect(commandsOf(bench)).not.toContain(writeOf('cli'));
    expect(gateRuns(bench)).toBe(1);
    expect(bench.followUps[0]?.gate?.name).toBe('api-report');
  });
});

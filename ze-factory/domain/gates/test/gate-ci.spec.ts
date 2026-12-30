import { describe, expect, it } from '@rstest/core';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { API_REPORT_COMMAND, RED_REPOSITORY_COMMAND } from '../src/gate-ci-names.ts';
import { API_REPORT_EXIT } from '../src/gate-ci.ts';
import { gatesFor, gatesLeftOut } from '../src/gate-parse.ts';
import { RUNNER, again, gate, gateNamesOf, logsOf, setup, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const GREEN = { localGates: ['clean-tree', 'has-commits', 'api-report'] } as const;
const RED = {
  state: 'red',
  localGates: ['clean-tree', 'has-commits', 'red-repository'],
} as const;

function logOf(tasks: readonly string[], sections: Readonly<Record<string, string>>): string {
  return [
    ...Object.entries(sections).flatMap(([task, text]) => [`> nx run ${task}`, '', text, '']),
    ' NX   Running targets for project tools failed',
    '',
    'Failed tasks:',
    '',
    ...tasks.map((task) => `- ${task}`),
  ].join('\n');
}

function failing(command: readonly string[], stdout: string): NonNullable<Setup['rules']> {
  return [{ match: [...command], output: { code: 1, stdout } }];
}

const LINT = 'tools:changed-lint';
const SPEC_LINE = 'packages/cli/test/pending.spec.ts:100:3 local/exact-message-assertion Assert it';
const SOURCE_LINE = 'packages/cli/src/deps.ts:48:3 local/no-param Rename it';
const CLOCK_LINE = '15:29:24 [content] Syncing content';
const SYNC_LINES = `${CLOCK_LINE}\n15:29:24 [types] Generated 405ms`;

const summaryOf = (count: number): string => `changed-lint: 3 files, ${String(count)} findings`;
const SWEEP_LINE =
  'changed-lint: Mechanical-sweep local/no-param in 1a2b3c4: changed-lint has no autofix for this rule; change packages/cli/test/pending.spec.ts in a hand-edit commit without the trailer';

async function redCause(stdout: string): Promise<string> {
  const { result } = await gate({ input: RED, rules: failing(RED_REPOSITORY_COMMAND, stdout) });
  return result.kind === 'failed' ? result.cause : result.kind;
}

describe('gates of the CI jobs: unit tests generated from this BDD description: Given a list of local gates that names api-report or red-repository, When the runner runs the gates, Then GREEN checks the API reports and RED checks the format and the changed lint (GCI-01, GCI-02), a failed report names the exports with no warning line (GCI-03), a format error stops RED (GCI-04), a lint finding stops RED only in a file that GREEN may not edit (GCI-05, GCI-06), a command that gives no verdict is a fault of the runner (GCI-07), a changed lint that crashed, that names fewer findings than it counted or that is no named task is a fault and no pass (GCI-08), and a refused sweep commit stops RED (GCI-09), and a reused pass keeps its notes (GCI-10)', () => {
  it('[GCI-01] each gate runs only in its state and only when the list names it, and the preflight stays last (valid)', () => {
    expect(gatesFor('green', ['preflight', 'api-report', 'vocabulary'])).toStrictEqual([
      'vocabulary',
      'api-report',
      'preflight',
    ]);
    expect(gatesFor('red', ['red-repository', 'red-lint-types', 'api-report'])).toStrictEqual([
      'red-lint-types',
      'red-repository',
    ]);
    expect(gatesFor('green', undefined)).not.toContain('api-report');
    expect(gatesFor('red', undefined)).not.toContain('red-repository');
    expect(gatesLeftOut('green', ['clean-tree'])).not.toContain('api-report');
  });

  it('[GCI-02] a pass runs one heavy command for each gate (valid)', async () => {
    const green = await gate({ input: GREEN });
    expect(green.result.kind).toBe('pass');
    expect(gateNamesOf(green.s)).toStrictEqual(['api-report']);
    const red = await gate({ input: RED });
    expect(red.result.kind).toBe('pass');
    expect(gateNamesOf(red.s)).toStrictEqual(['red-repository']);
    expect(red.s.exec.calls.every((call) => call.heavy === true)).toBe(true);
  });

  it('[GCI-03] an export with no doc block comes back with its name, and the warnings of old exports do not (invalid)', async () => {
    const stdout = logOf(['kernel:api-report'], {
      'kernel:api-report':
        'warning: old.d.ts:2: Missing documentation for "Old"\nscope.d.ts:2: Missing documentation for "ScopeOptions"',
    });
    const { result } = await gate({ input: GREEN, rules: failing(API_REPORT_COMMAND, stdout) });
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'api-report',
      tasks: ['kernel:api-report'],
      findings: [{ exit: API_REPORT_EXIT }],
    });
    expect(whyOf(result)).toContain('kernel:api-report');
    expect(whyOf(result)).toContain('"ScopeOptions"');
    expect(whyOf(result)).not.toContain('"Old"');
    expect(logsOf(result)).toStrictEqual([`${SAMPLE_RUN_DIR}/logs/gate-1-api-report.log`]);
  });

  it('[GCI-04] a format error of RED names the file (invalid)', async () => {
    const stdout = logOf(['tools:format-check'], {
      'tools:format-check': 'packages/a/test/plan-readers.spec.ts (4ms)',
    });
    const { result } = await gate({ input: RED, rules: failing(RED_REPOSITORY_COMMAND, stdout) });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-repository' });
    expect(whyOf(result)).toContain('plan-readers.spec.ts');
  });

  it('[GCI-05] a lint finding in a spec stops RED, and only that finding is named (invalid)', async () => {
    const stdout = logOf([LINT], { [LINT]: `${SOURCE_LINE}\n${SPEC_LINE}` });
    const { result } = await gate({ input: RED, rules: failing(RED_REPOSITORY_COMMAND, stdout) });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-repository' });
    expect(whyOf(result)).toContain(SPEC_LINE);
    expect(whyOf(result)).not.toContain('deps.ts');
  });

  it('[GCI-06] a lint finding in a source file only is a note: the plan can give that repair to GREEN (valid)', async () => {
    const stdout = logOf([LINT], { [LINT]: `${SOURCE_LINE}\n${summaryOf(1)}` });
    const { result } = await gate({ input: RED, rules: failing(RED_REPOSITORY_COMMAND, stdout) });
    expect(result.kind === 'pass' ? result.notes.join(' ') : '').toContain('GREEN repairs them');
  });

  it('[GCI-10] a second round that reuses the pass keeps the note for GREEN, and a pass with no note adds none (valid, invalid)', async () => {
    const stdout = logOf([LINT], { [LINT]: `${SOURCE_LINE}\n${summaryOf(1)}` });
    const noted = setup({
      input: RED,
      runner: RUNNER,
      rules: failing(RED_REPOSITORY_COMMAND, stdout),
    });
    const first = await again(noted);
    const second = await again(noted);
    const kept = first.kind === 'pass' ? first.notes : [];
    expect(kept.join(' ')).toContain('GREEN repairs them');
    expect(second.kind === 'pass' ? second.notes : []).toStrictEqual([
      expect.stringContaining('red-repository: passed earlier at'),
      ...kept,
    ]);
    const plain = setup({ input: RED, runner: RUNNER });
    await again(plain);
    const reused = await again(plain);
    expect(reused.kind === 'pass' ? reused.notes : []).toHaveLength(1);
  });

  it('[GCI-07] a command that is killed or runs too long is a fault of the runner and no follow-up (exceptional)', async () => {
    const killed = await gate({ input: RED, rules: failing(RED_REPOSITORY_COMMAND, 'killed') });
    expect(killed.result.kind === 'failed' ? killed.result.cause : '').toContain('gate-tool-fault');
    const late = await gate({
      input: GREEN,
      rules: [{ match: [...API_REPORT_COMMAND], error: 'timeout' }],
    });
    expect(late.result.kind === 'failed' ? late.result.cause : '').toContain('api-report');
  });

  it('[GCI-08] a changed lint that linted nothing, that lost a finding line or its summary, and a failed run that names no task are faults of the runner (exceptional)', async () => {
    const crashed = 'changed-lint: no merge base of origin/main and HEAD; nothing was linted';
    const outputs = [crashed, `${SOURCE_LINE}\n${summaryOf(2)}`, SOURCE_LINE, summaryOf(0)];
    for (const output of outputs) {
      expect(await redCause(logOf([LINT], { [LINT]: output }))).toContain(
        'gate-tool-fault: red-repository',
      );
    }
    expect(await redCause(logOf([], {}))).toContain('gate-tool-fault: red-repository');
  });

  it('[GCI-09] a sweep commit whose rule has no autofix comes back with the line that names the file, also beside findings of GREEN (invalid)', async () => {
    const outputs = [
      `${SWEEP_LINE}\n${summaryOf(0)}`,
      `${SWEEP_LINE}\n${SOURCE_LINE}\n${summaryOf(1)}`,
    ];
    for (const output of outputs) {
      const stdout = logOf([LINT], { [LINT]: output });
      const { result } = await gate({ input: RED, rules: failing(RED_REPOSITORY_COMMAND, stdout) });
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-repository' });
      expect(whyOf(result)).toContain(SWEEP_LINE);
      expect(whyOf(result)).not.toContain('deps.ts');
    }
  });

  it('[GCI-11] a clock line of website:sync is no finding, so a finding for GREEN stays a note (valid)', async () => {
    const stdout = logOf([LINT], {
      'website:sync': SYNC_LINES,
      [LINT]: `${SOURCE_LINE}\n${summaryOf(1)}`,
    });
    const { result } = await gate({ input: RED, rules: failing(RED_REPOSITORY_COMMAND, stdout) });
    expect(result.kind === 'pass' ? result.notes.join(' ') : '').toContain('GREEN repairs them');
  });

  it('[GCI-12] a clock line does not stand in for a lost finding line, which stays a fault of the runner (exceptional)', async () => {
    const stdout = logOf([LINT], {
      'website:sync': CLOCK_LINE,
      [LINT]: `${SOURCE_LINE}\n${summaryOf(2)}`,
    });
    expect(await redCause(stdout)).toContain('gate-tool-fault: red-repository');
  });
});

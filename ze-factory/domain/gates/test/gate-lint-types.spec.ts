import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { gatesFor, gatesLeftOut } from '../src/gate-parse.ts';
import { RUNNER, again, gate, gateNamesOf, logsOf, setup, whyOf } from './support/gate-bench.ts';

const LOCAL = Object.freeze(['clean-tree', 'has-commits', 'vocabulary', 'lint-types']);
const INPUT = { localGates: LOCAL } as const;
const REPOSITORY = ['pnpm', 'nx', 'run-many', '-t', 'format-check,changed-lint'];
const AFFECTED = ['pnpm', 'nx', 'affected', '-t', 'lint,typecheck'];
const REPOSITORY_LOG = `${SAMPLE_RUN_DIR}/logs/gate-1-lint-types-repository.log`;
const AFFECTED_LOG = `${SAMPLE_RUN_DIR}/logs/gate-1-lint-types.log`;

function failedLog(task: string, line: string): string {
  return [
    `> nx run ${task}`,
    '',
    line,
    '',
    ' NX   Running targets for 2 projects failed',
    '',
    'Failed tasks:',
    '',
    `- ${task}`,
  ].join('\n');
}

function failing(match: readonly string[], task: string, line: string): ExecRule {
  return { match: [...match], output: { code: 1, stdout: failedLog(task, line) } };
}

describe('lint-types gate: unit tests generated from this BDD description: Given a green run whose list of local gates names lint-types, When the runner runs the gates, Then the format check, changed-lint, the lint and the type check run as short heavy jobs in two commands, a failure of either command is one follow-up with the failed tasks and the logs of both, a tool that gives no verdict is a fault of the runner, a pass is reused for the same head, and a run without the list leaves the gate to the preflight a command over the time limit leaves the verdict to CI and keeps no pass, and a hung command is a fault of the runner (GLT-01 to GLT-10)', () => {
  it('[GLT-01] a green list with lint-types runs it after the vocabulary and before the preflight, and red and a run with no list do not have it (valid)', () => {
    expect(gatesFor('green', ['preflight', 'lint-types', 'vocabulary'])).toStrictEqual([
      'vocabulary',
      'lint-types',
      'preflight',
    ]);
    expect(gatesFor('green', undefined)).not.toContain('lint-types');
    expect(gatesFor('red', ['lint-types', 'vocabulary'])).toStrictEqual(['vocabulary']);
    expect(gatesLeftOut('green', ['clean-tree'])).not.toContain('lint-types');
  });

  it('[GLT-02] both commands run as heavy jobs with the gate name lint-types and their own log, and the run passes (valid)', async () => {
    const { result, s } = await gate({ input: INPUT });
    expect(result.kind).toBe('pass');
    expect(gateNamesOf(s)).toStrictEqual(['vocabulary', 'lint-types-repository', 'lint-types']);
    const own = s.exec.calls.filter((call) => call.gate === 'lint-types');
    expect(own.map((call) => [call.command, ...call.args].slice(0, 5))).toStrictEqual([
      REPOSITORY,
      AFFECTED,
    ]);
    expect(own.every((call) => call.heavy === true)).toBe(true);
  });

  it('[GLT-03] a failed changed-lint is a follow-up that names the task and its first lines, and the type check still runs (invalid)', async () => {
    const { result, s } = await gate({
      input: INPUT,
      rules: [failing(REPOSITORY, 'tools:changed-lint', 'a.ts:1:1 error no-any')],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'lint-types' });
    expect(whyOf(result)).toContain('tools:changed-lint');
    expect(whyOf(result)).toContain('a.ts:1:1 error no-any');
    expect(logsOf(result)).toStrictEqual([REPOSITORY_LOG]);
    expect(gateNamesOf(s)).toContain('lint-types');
  });

  it('[GLT-04] a format failure and a type error of one head come back in one follow-up with both logs (invalid)', async () => {
    const { result } = await gate({
      input: INPUT,
      rules: [
        failing(REPOSITORY, 'tools:format-check', 'a.ts (4ms)'),
        failing(AFFECTED, 'kit:typecheck', 'a.ts(1,1): error TS2322: no'),
      ],
    });
    expect(result.kind === 'follow-up' ? result.findings : []).toHaveLength(2);
    expect(whyOf(result)).toContain('tools:format-check');
    expect(whyOf(result)).toContain('error TS2322');
    expect(logsOf(result)).toStrictEqual([REPOSITORY_LOG, AFFECTED_LOG]);
  });

  it('[GLT-05] a command that exits with no verdict line is a fault of the runner and no follow-up (exceptional)', async () => {
    const { result } = await gate({
      input: INPUT,
      rules: [{ match: AFFECTED, output: { code: 1, stdout: 'killed' } }],
    });
    expect(result.kind).toBe('failed');
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: lint-types');
  });

  it('[GLT-06] a finding of one command wins over the time limit of the other, so the model can go on (exceptional)', async () => {
    const { result } = await gate({
      input: INPUT,
      rules: [
        failing(REPOSITORY, 'tools:format-check', 'a.ts (4ms)'),
        { match: AFFECTED, error: 'timeout' },
      ],
    });
    expect(result.kind).toBe('follow-up');
    expect(logsOf(result)).toStrictEqual([REPOSITORY_LOG]);
  });

  it('[GLT-07] the second run on the same head reuses the pass and starts no command (valid)', async () => {
    const made = setup({ runner: RUNNER, input: INPUT });
    expect((await again(made)).kind).toBe('pass');
    const ran = made.exec.calls.length;
    const second = await again(made);
    expect(second.kind === 'pass' ? second.notes.join('; ') : '').toContain('lint-types: passed');
    expect(made.exec.calls).toHaveLength(ran);
  });

  it('[GLT-08] a stop during the first command starts no second command (exceptional)', async () => {
    let commands = 0;
    const made = setup({ input: { localGates: ['clean-tree', 'has-commits', 'lint-types'] } });
    const stopped = (): boolean => {
      commands = made.exec.calls.filter((call) => call.gate === 'lint-types').length;
      return commands > 0;
    };
    const result = await again({ ...made, input: { ...made.input, stopped } });
    expect(result).toStrictEqual({ kind: 'failed', cause: 'stopped-by-a-person' });
    expect(commands).toBe(1);
  });

  it('[GLT-09] a command over the time limit leaves the verdict to CI: the round passes with a note and one event, and no pass is kept (exceptional)', async () => {
    const made = setup({
      runner: RUNNER,
      input: INPUT,
      rules: [{ match: AFFECTED, error: 'timeout' }],
    });
    const first = await again(made);
    expect(first.kind === 'pass' ? first.notes.join('; ') : '').toContain('so CI decides');
    expect(made.log.events.filter((event) => event.event === 'gate-over-limit')).toStrictEqual([
      {
        slot: made.input.slot,
        event: 'gate-over-limit',
        detail: {
          issue: made.input.issue,
          gate: 'lint-types',
          logs: ['lint-types'],
          limitMinutes: 120,
        },
      },
    ]);
    const ran = made.exec.calls.length;
    expect((await again(made)).kind).toBe('pass');
    expect(made.exec.calls.slice(ran).map((call) => call.gate)).toStrictEqual([
      'lint-types',
      'lint-types',
    ]);
  });

  it('[GLT-10] a command that hung stays a fault of the runner, because a hang is no large change (exceptional)', async () => {
    const made = setup({ input: INPUT });
    const exec: Exec = (input) =>
      op<{ errors: ExecError }>('hanging-exec')(async (ctx) => {
        if (input.args[1] !== 'affected') return ctx.use(made.exec(input));
        const message = 'pnpm: hung: no process of its tree changed in 300000 ms';
        return ctx.fail(new ExecError({ message, command: [input.command], reason: 'timeout' }));
      });
    const result = await again({ ...made, deps: { ...made.deps, exec } });
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: lint-types');
  });
});

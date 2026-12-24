import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { gatesFor, gatesOf } from '../src/gate-parse.ts';
import {
  RUNNER,
  WORKTREE,
  again,
  gate,
  gateNamesOf,
  logsOf,
  setup,
  whyOf,
} from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import type { GateResult } from '../src/gates.ts';

const REPOSITORY = ['pnpm', 'nx', 'run-many', '-t', 'format-check,changed-lint'];
const AFFECTED = ['pnpm', 'nx', 'affected', '-t', 'lint,typecheck'];
const COMMANDS = [
  [...REPOSITORY, '-p', 'tools', '--output-style=static'],
  [...AFFECTED, '--base=origin/main', '--output-style=static'],
];
const NAMES = ['lint-types-repository', 'lint-types'];
const LOCAL = ['clean-tree', 'has-commits', 'lint-types'];
const INPUT = { localGates: LOCAL };
const CHANGED = { diff: 'ze-factory/domain/gates/src/a.ts\n' };
const REPOSITORY_LOG = `${SAMPLE_RUN_DIR}/logs/gate-1-lint-types-repository.log`;
const AFFECTED_LOG = `${SAMPLE_RUN_DIR}/logs/gate-1-lint-types.log`;
const ESC = String.fromCodePoint(27);
const FAILED = ['', 'Failed tasks:', '- zf-gates:lint'].join('\n');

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

async function run(stdout: string, code = 1, more: Setup = {}) {
  return await gate({
    git: CHANGED,
    input: INPUT,
    rules: [{ match: AFFECTED, output: { code, stdout } }],
    ...more,
  });
}

function causeOf(result: GateResult): string {
  return result.kind === 'failed' ? result.cause : '';
}

async function problemsOf(lines: readonly string[]): Promise<readonly string[]> {
  const { result } = await run(`${lines.join('\n')}\n${FAILED}`);
  return result.kind === 'follow-up' ? result.findings.map((found) => found.what) : [];
}

describe('the lint-types gate of green: unit tests generated from this BDD description: Given a green branch with changed files, When the gate lint-types runs, Then the format check, changed-lint, the lint and the typecheck run in two heavy commands with no token and a clean run passes (GLT-01), each eslint, oxlint and tsc error is one finding with file, line and message (GLT-02, GLT-03, GLT-04), the findings are cut in number and width and warnings are left out (GLT-05), a failed task with no readable error still comes back with the log (GLT-06), an nx that cannot run is a fault of the runner and no finding (GLT-07), a branch with no changed file runs no command and an unread diff runs the commands (GLT-08), only green runs the gate, before the preflight (GLT-09), an nx that stops because the workspace is out of sync comes back with the log (GLT-10), a sync generator that failed to run stays a fault of the runner (GLT-11), errors that differ only past the shown width stay separate findings (GLT-12), a path with a space reads in every one-line form (GLT-13), the order of the list does not matter (GLT-14), a failure of either command is one follow-up with the logs of both (GLT-15, GLT-16), a command with no verdict is a fault of the runner (GLT-17), a finding wins over the time limit of the other command (GLT-18), a pass is reused for the same head (GLT-19), a stop starts no second command (GLT-20), a task with no readable error is named next to the errors of another task (GLT-21), a command over the time limit leaves the verdict to CI and keeps no pass (GLT-22) and a hung command is a fault of the runner (GLT-23)', () => {
  it('[GLT-01] a clean branch passes after two heavy commands, the format check with changed-lint and then the affected lint and typecheck, each with its own log and no token in its env (valid)', async () => {
    const { result, s } = await run('NX   Successfully ran targets lint, typecheck', 0);
    expect(result.kind).toBe('pass');
    expect(gateNamesOf(s)).toStrictEqual(NAMES);
    expect(s.exec.calls.map((call) => [call.command, ...call.args])).toStrictEqual(COMMANDS);
    for (const call of s.exec.calls) {
      expect(call).toMatchObject({ heavy: true, gate: 'lint-types', cwd: WORKTREE });
      expect(call.env?.['GH_TOKEN']).toBeUndefined();
      expect(call.env?.['GITHUB_TOKEN']).toBeUndefined();
    }
  });

  it('[GLT-02] an eslint error is a finding with the path in the repository, the line, the column, the message and the rule (invalid)', async () => {
    const { result } = await run(
      [
        `${ESC}[4m${WORKTREE}/ze-factory/domain/gates/src/a.ts${ESC}[24m`,
        `  ${ESC}[2m30:26${ESC}[22m  ${ESC}[31merror${ESC}[39m  Unexpected any. Specify a different type  ${ESC}[2m@typescript-eslint/no-explicit-any${ESC}[22m`,
        '',
        '✖ 1 problem (1 error, 0 warnings)',
        FAILED,
      ].join('\n'),
    );
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'lint-types',
      findings: [
        {
          what: 'ze-factory/domain/gates/src/a.ts:30:26: Unexpected any. Specify a different type @typescript-eslint/no-explicit-any',
          logs: [AFFECTED_LOG],
          exit: undefined,
        },
      ],
    });
  });

  it('[GLT-03] a type error in the pretty and in the plain form of tsc is a finding with file, line and message (invalid)', async () => {
    expect(
      await problemsOf([
        `${ESC}[96mpackages/a/src/a.ts${ESC}[0m:${ESC}[93m29${ESC}[0m:${ESC}[93m14${ESC}[0m - ${ESC}[91merror${ESC}[0m TS2322: Type 'string' is not assignable to type 'number'.`,
        "packages/a/src/b.ts(3,7): error TS2304: Cannot find name 'nope'.",
      ]),
    ).toStrictEqual([
      "packages/a/src/a.ts:29:14: TS2322: Type 'string' is not assignable to type 'number'.",
      "packages/a/src/b.ts:3:7: TS2304: Cannot find name 'nope'.",
    ]);
  });

  it('[GLT-04] an oxlint error is a finding with file, line and message, and the same error twice is one finding (invalid)', async () => {
    const line = 'packages/a/src/a.ts:30:3: error eslint(no-debugger): `debugger` is not allowed';
    expect(await problemsOf([line, line])).toStrictEqual([
      'packages/a/src/a.ts:30:3: eslint(no-debugger): `debugger` is not allowed',
    ]);
  });

  it('[GLT-05] eight findings show, the rest is counted, a long line is cut and a warning is left out (invalid)', async () => {
    const found = await problemsOf([
      `${WORKTREE}/src/w.ts`,
      '  1:1  warning  only a warning  some-rule',
      ...Array.from(
        { length: 10 },
        (_, at) => `src/a.ts(${String(at + 1)},1): error TS1: ${'x'.repeat(300)}`,
      ),
    ]);
    expect(found).toHaveLength(9);
    expect(found[0]).toHaveLength(200);
    expect(found[8]).toBe('and 2 more errors in the log');
    expect(found.join('\n')).not.toContain('only a warning');
  });

  it('[GLT-06] a failed task with no error line that reads comes back with the exit code and the log (invalid)', async () => {
    const { result } = await run(FAILED);
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'lint-types',
      findings: [{ what: 'lint-types exited with 1' }],
    });
    expect(logsOf(result)).toStrictEqual([AFFECTED_LOG]);
  });

  it('[GLT-07] an nx that is not installed or that ends with no task line is a fault of the runner and no finding (exceptional)', async () => {
    const missing = await run('', 1, { rules: [{ match: AFFECTED, error: 'not-installed' }] });
    expect(causeOf(missing.result)).toContain('gate-tool-fault: lint-types: the tool is missing');
    const silent = await run('ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL Command "nx" not found');
    expect(causeOf(silent.result)).toContain('gate-tool-fault: lint-types');
  });

  it('[GLT-08] a branch with no changed file passes with no command, and a diff that cannot be read runs the commands (exceptional)', async () => {
    const empty = await run('', 1, { git: { diff: '\n' } });
    expect(empty.result.kind).toBe('pass');
    expect(empty.s.exec.calls).toStrictEqual([]);
    const unread = await run('', 0, {
      tweak: (git) => {
        git.failNext('diff', 'fatal: bad revision', 'git diff failed');
        return git;
      },
    });
    expect(unread.result.kind).toBe('pass');
    expect(gateNamesOf(unread.s)).toStrictEqual(NAMES);
  });

  it('[GLT-09] green runs the gate before the preflight and red does not have it (valid)', () => {
    const green = gatesOf('green');
    expect(green.indexOf('lint-types')).toBe(green.indexOf('preflight') - 1);
    expect(gatesOf('red')).not.toContain('lint-types');
  });

  it('[GLT-10] an nx that stops before any task because the workspace is out of sync is a follow-up with the log (invalid)', async () => {
    const { result } = await run(
      [
        `${ESC}[31m NX ${ESC}[39m  ${ESC}[31mThe workspace is out of sync${ESC}[39m`,
        '',
        '[@nx/js:typescript-sync]: Some TypeScript project references are missing.',
      ].join('\n'),
    );
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'lint-types',
      findings: [{ what: 'lint-types exited with 1; Nx says: the workspace is out of sync' }],
    });
    expect(logsOf(result)).toStrictEqual([AFFECTED_LOG]);
  });

  it('[GLT-11] a sync generator that failed to run is a fault of the runner and no finding (exceptional)', async () => {
    const { result } = await run(
      ' NX   The workspace is probably out of sync because a sync generator failed to run',
    );
    expect(causeOf(result)).toContain('gate-tool-fault: lint-types');
  });

  it('[GLT-12] two errors at one place that differ only past the shown width are two findings (invalid)', async () => {
    const found = await problemsOf(
      ['first', 'second'].map((end) => `src/a.ts(1,1): error TS1: ${'x'.repeat(300)} ${end}`),
    );
    expect(found.map((what) => what.length)).toStrictEqual([200, 200]);
  });

  it('[GLT-13] a path with a space is read from both forms of tsc and from oxlint (invalid)', async () => {
    expect(
      await problemsOf([
        "src/my file.ts(3,7): error TS2304: Cannot find name 'a'.",
        "src/my file.ts:4:2 - error TS2304: Cannot find name 'b'.",
        'src/my file.ts:5:1: error eslint(no-debugger): no',
      ]),
    ).toStrictEqual([
      "src/my file.ts:3:7: TS2304: Cannot find name 'a'.",
      "src/my file.ts:4:2: TS2304: Cannot find name 'b'.",
      'src/my file.ts:5:1: eslint(no-debugger): no',
    ]);
  });

  it('[GLT-14] a list in another order runs the gate after the vocabulary and before the preflight, and a red list that names it does not run it (valid, invalid)', () => {
    expect(gatesFor('green', ['preflight', 'lint-types', 'vocabulary'])).toStrictEqual([
      'vocabulary',
      'lint-types',
      'preflight',
    ]);
    expect(gatesFor('red', ['lint-types', 'vocabulary'])).toStrictEqual(['vocabulary']);
  });

  it('[GLT-15] a failed changed-lint is a follow-up that names the task and its first lines, and the type check still runs (invalid)', async () => {
    const { result, s } = await gate({
      git: CHANGED,
      input: INPUT,
      rules: [failing(REPOSITORY, 'tools:changed-lint', 'a.ts:1:1 error no-any')],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'lint-types' });
    expect(whyOf(result)).toContain('tools:changed-lint');
    expect(whyOf(result)).toContain('a.ts:1:1 error no-any');
    expect(logsOf(result)).toStrictEqual([REPOSITORY_LOG]);
    expect(gateNamesOf(s)).toContain('lint-types');
  });

  it('[GLT-16] a format failure and a type error of one head come back in one follow-up with both logs (invalid)', async () => {
    const { result } = await gate({
      git: CHANGED,
      input: INPUT,
      rules: [
        failing(REPOSITORY, 'tools:format-check', 'a.ts (4ms)'),
        failing(AFFECTED, 'kit:typecheck', 'a.ts(1,1): error TS2322: no'),
      ],
    });
    expect(result.kind === 'follow-up' ? result.findings : []).toHaveLength(2);
    expect(whyOf(result)).toContain('tools:format-check');
    expect(whyOf(result)).toContain('a.ts:1:1: TS2322: no');
    expect(logsOf(result)).toStrictEqual([REPOSITORY_LOG, AFFECTED_LOG]);
  });

  it('[GLT-17] a command that exits with no verdict line is a fault of the runner and no follow-up (exceptional)', async () => {
    const { result } = await gate({
      git: CHANGED,
      input: INPUT,
      rules: [{ match: AFFECTED, output: { code: 1, stdout: 'killed' } }],
    });
    expect(result.kind).toBe('failed');
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: lint-types');
  });

  it('[GLT-18] a finding of one command wins over a time limit of the other, so the model can go on (exceptional)', async () => {
    const { result } = await gate({
      git: CHANGED,
      input: INPUT,
      rules: [
        failing(REPOSITORY, 'tools:format-check', 'a.ts (4ms)'),
        { match: AFFECTED, error: 'timeout' },
      ],
    });
    expect(result.kind).toBe('follow-up');
    expect(logsOf(result)).toStrictEqual([REPOSITORY_LOG]);
  });

  it('[GLT-19] the second run on the same head reuses the pass and starts no command (valid)', async () => {
    const made = setup({ git: CHANGED, runner: RUNNER, input: INPUT });
    expect((await again(made)).kind).toBe('pass');
    const ran = made.exec.calls.length;
    const second = await again(made);
    expect(second.kind === 'pass' ? second.notes.join('; ') : '').toContain('lint-types: passed');
    expect(made.exec.calls).toHaveLength(ran);
  });

  it('[GLT-20] a stop during the first command starts no second command (exceptional)', async () => {
    let commands = 0;
    const made = setup({ git: CHANGED, input: INPUT });
    const stopped = (): boolean => {
      commands = made.exec.calls.filter((call) => call.gate === 'lint-types').length;
      return commands > 0;
    };
    const result = await again({ ...made, input: { ...made.input, stopped } });
    expect(result).toStrictEqual({ kind: 'failed', cause: 'stopped-by-a-person' });
    expect(commands).toBe(1);
  });

  it('[GLT-21] a failed task with no error line that reads is still named next to the errors of another task of the same command (invalid)', async () => {
    const found = await problemsOf([
      '> nx run kit:lint',
      `${WORKTREE}/src/a.ts`,
      '  1:2  error  no  some-rule',
      '> nx run kit:typecheck',
      'the compiler stopped',
      ' NX   Running targets lint, typecheck for 2 projects failed',
      'Failed tasks:',
      '- kit:lint',
      '- kit:typecheck',
    ]);
    expect(found).toStrictEqual([
      'src/a.ts:1:2: no some-rule',
      'failed task kit:typecheck (the first lines of its output that are no warning: the compiler stopped)',
    ]);
  });

  it('[GLT-22] a command over the time limit leaves the verdict to CI: the round passes with a note and one event, and no pass is kept (exceptional)', async () => {
    const made = setup({
      git: CHANGED,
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

  it('[GLT-23] a command that hung stays a fault of the runner, because a hang is no large change (exceptional)', async () => {
    const made = setup({ git: CHANGED, input: INPUT });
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

import { describe, expect, it } from '@rstest/core';
import { gatesOf } from '../src/gate-parse.ts';
import { gate, gateNamesOf, logsOf, WORKTREE } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import type { GateResult } from '../src/gates.ts';

const NX = ['pnpm', 'nx', 'affected', '-t', 'lint,typecheck'];
const COMMAND = [...NX.slice(1), '--base=origin/main', '--output-style=static'];
const LOCAL = ['clean-tree', 'has-commits', 'lint-types'];
const LOG = `${SAMPLE_RUN_DIR}/logs/gate-1-lint-types.log`;
const ESC = String.fromCodePoint(27);
const FAILED = ['', 'Failed tasks:', '- zf-gates:lint'].join('\n');

async function run(stdout: string, code = 1, more: Setup = {}) {
  return await gate({
    git: { diff: 'ze-factory/domain/gates/src/a.ts\n' },
    input: { localGates: LOCAL },
    rules: [{ match: NX, output: { code, stdout } }],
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

describe('the lint-types gate of green: unit tests generated from this BDD description: Given a green branch with changed files, When the gate lint-types runs, Then nx affected runs lint and typecheck on the heavy lane with no token and a clean run passes (GLT-01), each eslint, oxlint and tsc error is one finding with file, line and message (GLT-02, GLT-03, GLT-04), the findings are cut in number and width and warnings are left out (GLT-05), a failed task with no readable error still comes back with the log (GLT-06), an nx that cannot run is a fault of the runner and no finding (GLT-07), a branch with no changed file runs no command and an unread diff runs the command (GLT-08), only green runs the gate, before the preflight (GLT-09), an nx that stops because the workspace is out of sync comes back with the log (GLT-10), a sync generator that failed to run stays a fault of the runner (GLT-11), errors that differ only past the shown width stay separate findings (GLT-12) and a path with a space reads in every one-line form (GLT-13)', () => {
  it('[GLT-01] a clean branch passes after one heavy nx affected run of lint and typecheck with no token in its env (valid)', async () => {
    const { result, s } = await run('NX   Successfully ran targets lint, typecheck', 0);
    expect(result.kind).toBe('pass');
    expect(gateNamesOf(s)).toStrictEqual(['lint-types']);
    const [call] = s.exec.calls;
    expect([call?.command, ...(call?.args ?? [])]).toStrictEqual(['pnpm', ...COMMAND]);
    expect(call).toMatchObject({ heavy: true, gate: 'lint-types', cwd: WORKTREE });
    expect([call?.env?.['GH_TOKEN'], call?.env?.['GITHUB_TOKEN']]).toStrictEqual([
      undefined,
      undefined,
    ]);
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
          logs: [LOG],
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
    expect(logsOf(result)).toStrictEqual([LOG]);
  });

  it('[GLT-07] an nx that is not installed or that ends with no task line is a fault of the runner and no finding (exceptional)', async () => {
    const missing = await run('', 1, { rules: [{ match: NX, error: 'not-installed' }] });
    expect(causeOf(missing.result)).toContain('gate-tool-fault: lint-types: the tool is missing');
    const silent = await run('ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL Command "nx" not found');
    expect(causeOf(silent.result)).toContain('gate-tool-fault: lint-types');
  });

  it('[GLT-08] a branch with no changed file passes with no command, and a diff that cannot be read runs the command (exceptional)', async () => {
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
    expect(gateNamesOf(unread.s)).toStrictEqual(['lint-types']);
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
    expect(logsOf(result)).toStrictEqual([LOG]);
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
});

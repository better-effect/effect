import { describe, expect, it } from '@rstest/core';
import { proofReportOf } from '../src/proof-report.ts';
import { reportOf } from '../src/test-report.ts';
import { namesOfRound } from '../src/run-rules.ts';

const SPEC = 'packages/a/test/x.spec.ts';
const DUMP = ['PATH=/opt/bin', 'export HOME=/Users/ann', '{"USER":"ann"}', 'declare -x LANG=C'];

function specReport(message: string): string {
  const failure = {
    path: SPEC,
    timeout: false,
    title: '[X-01] adds',
    types: ['AssertionError'],
    messages: [message],
    files: [],
  };
  const counts = { tests: 3, failedTests: 1, testFiles: 1, failedFiles: 1 };
  const run = {
    spec: SPEC,
    where: 'a tree, at `abc`',
    cwd: '/Users/ann/tree',
    line: 'node rstest run test/x.spec.ts',
    code: 1,
    note: undefined,
    read: { failures: [failure], complete: false, counts },
    output: 'PATH=/x\n',
  };
  const files = reportOf(namesOfRound(1), ['You asked for: run-tests. Each spec ran once.'], [run]);
  return files[0]?.text ?? '';
}

function targetReport(output: readonly string[]): string {
  return [
    '$ pnpm nx run a:test',
    'cwd: /Users/ann/tree',
    'ran on: a tree',
    'exit code: 1',
    '',
    ...output,
    '',
  ].join('\n');
}

describe('the report of a proof that goes to a public branch: unit tests generated from this BDD description: Given the report of a patched run, When it is made ready for the public, Then the command, the exit code, the counts, the failed cases and their messages stay (PRR-01, PRR-02), the working folder, the environment and the free output go (PRR-01 to PRR-03), and a long line, a long list, a run that did not start and an empty text are safe (PRR-04, PRR-05)', () => {
  it('[PRR-01] a spec report keeps its facts and its failed cases, and loses the working folder and the log name (valid)', () => {
    const text = proofReportOf(specReport('expected 1 to be 2'));
    expect(text).toContain('You asked for: run-tests');
    expect(text).toContain('- command: `node rstest run test/x.spec.ts`');
    expect(text).toContain('- exit code: 1');
    expect(text).toContain('- counts: 3 tests, 1 failed');
    expect(text).toContain(
      '- `[X-01] adds`: error type: AssertionError. Message: expected 1 to be 2',
    );
    expect(text).not.toContain('cwd');
    expect(text).not.toContain('whole output');
  });

  it('[PRR-02] a target report keeps the counts and the failed cases of the md report, and the errors of a compiler (valid)', () => {
    const summary = [
      '# Rstest Test Execution Report',
      '## Summary',
      '```json',
      '{"counts":{"tests":2,"failedTests":1,"testFiles":1,"failedFiles":1}}',
      '```',
    ];
    const failed = [`- [F01] ${SPEC} :: adds`, '  - type: TypeError', '  - message: boom'];
    const text = proofReportOf(
      targetReport([...summary, ...failed, 'src/a.ts(1,2): error TS2322: no', 'free words']),
    );
    expect(text).toContain('$ pnpm nx run a:test');
    expect(text).toContain('counts: 2 tests, 1 failed');
    expect(text).toContain('- `adds`: error type: TypeError. Message: boom');
    expect(text).toContain('error TS2322: no');
    expect(text).not.toContain('free words');
    expect(text).not.toContain('cwd');
  });

  it('[PRR-03] the lines of an environment never stay, also when one looks like an error (invalid)', () => {
    const text = proofReportOf(targetReport([...DUMP, 'X=error TS1: a']));
    expect(text).toBe('$ pnpm nx run a:test\nran on: a tree\nexit code: 1\n\n');
  });

  it('[PRR-04] a long line and a long list are cut (exceptional)', () => {
    expect(proofReportOf(specReport('y'.repeat(1400)))).toContain('[cut]');
    const many = Array.from({ length: 500 }, (_, at) => `a.ts(${String(at)},1): error TS1: x`);
    const lines = proofReportOf(targetReport(many)).trimEnd().split('\n');
    expect(lines).toHaveLength(201);
    expect(lines.at(-1)).toBe('(304 more lines)');
  });

  it('[PRR-05] a run that did not start says why, and an empty text gives no line (exceptional)', () => {
    const none = '$ nx\nran on: t\nexit code: none\nnot run: no program\n';
    expect(proofReportOf(none)).toContain('not run: no program');
    expect(proofReportOf('')).toBe('\n');
  });
});

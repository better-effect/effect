import { describe, expect, it } from '@rstest/core';
import type { RemoteUnit } from '@better-effect/zf-ports';
import { requestMessageOf, requestRunsOf } from '../src/ci-request-log.ts';

const UNITS: readonly RemoteUnit[] = [
  { kind: 'spec', path: 'packages/a/test/x.spec.ts' },
  { kind: 'target', project: 'cli', target: 'test' },
];
const ROOT = '/home/runner/work/effect/effect';
const SPEC_LINE = 'node node_modules/@rstest/core/bin/rstest.js run test/x.spec.ts';
const GOOD = [
  'Run set -uo pipefail',
  `runner-test-root: ${ROOT}`,
  `runner-test-begin: 1 packages/a ${SPEC_LINE}`,
  '| ---',
  `| at ${ROOT}/packages/a/test/x.spec.ts`,
  '|',
  '',
  'runner-test-end: 1 1',
  'runner-test-begin: 2 . pnpm nx run cli:test --output-style=static',
  '| runner-test-end: 2 0',
  'runner-test-end: 2 0',
  'Post job cleanup.',
].join('\n');

describe('the log of a run of session requests: unit tests generated from this BDD description: Given the units that the director asks a workflow to run, When it writes the message and reads the log, Then the message has one line for each unit (CRL-01), each unit gives its exit code, folder, command and output with the paths of the repository (CRL-02), a mark inside an output line is text (CRL-03), a log with a missing, repeated, unordered or unknown mark gives nothing (CRL-04), and a spec that is not there and a unit over its time have no code and say why (CRL-05)', () => {
  it('[CRL-01] the message names each unit, and the website only when it is wanted (valid)', () => {
    expect(requestMessageOf({ issue: 824, units: UNITS, website: false })).toBe(
      'runner tests of issue 824\n\nrunner-test: 1 spec packages/a/test/x.spec.ts\nrunner-test: 2 target cli test\n',
    );
    expect(requestMessageOf({ issue: 824, units: UNITS, website: true })).toContain(
      '\nrunner-test-website: yes\n',
    );
  });

  it('[CRL-02] each unit gives its code, its folder, its command and its output (valid)', () => {
    expect(requestRunsOf(GOOD, 2)).toStrictEqual([
      {
        code: 1,
        note: undefined,
        cwd: 'packages/a',
        line: SPEC_LINE,
        output: '---\nat packages/a/test/x.spec.ts\n\n',
      },
      {
        code: 0,
        note: undefined,
        cwd: '.',
        line: 'pnpm nx run cli:test --output-style=static',
        output: 'runner-test-end: 2 0\n',
      },
    ]);
  });

  it('[CRL-03] an output line that looks like a mark never changes the code (invalid)', () => {
    const forged = GOOD.replace('| ---', '| runner-test-end: 1 0');
    expect(requestRunsOf(forged, 2)?.[0]?.code).toBe(1);
  });

  it('[CRL-04] a log that is not whole or holds a mark twice gives no answer (invalid)', () => {
    const lines = GOOD.split('\n');
    const without = (at: number): string => lines.filter((_, index) => index !== at).join('\n');
    expect(requestRunsOf(without(1), 2)).toBeUndefined();
    expect(requestRunsOf(without(7), 2)).toBeUndefined();
    expect(requestRunsOf(without(10), 2)).toBeUndefined();
    expect(requestRunsOf(GOOD, 1)).toBeUndefined();
    expect(requestRunsOf(GOOD, 3)).toBeUndefined();
    const twice = [...lines.slice(0, 8), 'runner-test-end: 1 0', ...lines.slice(8)].join('\n');
    expect(requestRunsOf(twice, 2)).toBeUndefined();
    expect(requestRunsOf(GOOD.replace('begin: 1', 'begin: 2'), 2)).toBeUndefined();
    expect(requestRunsOf(GOOD.replace('end: 1 1', 'end: 1 ok'), 2)).toBeUndefined();
    expect(requestRunsOf('', 1)).toBeUndefined();
  });

  it('[CRL-05] a missing spec and a unit over its time have a note in place of a code (exceptional)', () => {
    expect(requestRunsOf(GOOD.replace('end: 1 1', 'end: 1 missing'), 2)?.[0]).toMatchObject({
      code: undefined,
      note: 'not run: the spec does not exist there',
    });
    expect(requestRunsOf(GOOD.replace('end: 1 1', 'end: 1 late'), 2)?.[0]).toMatchObject({
      code: undefined,
      note: 'not run: the command did not end in 10 minutes',
    });
  });
});

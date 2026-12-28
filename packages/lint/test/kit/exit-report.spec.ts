import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import type { Context, Fix, Fixer, Node } from '@oxlint/plugins';
import { asRecord } from '../../src/kit/ast.ts';
import { reporterOf } from '../support/fakes.ts';
import { nodeOf, parse } from '../support/parse.ts';
import { reportExitRewrite } from '../../src/kit/exit-report.ts';

interface Rewrite {
  readonly node: Node;
  readonly messageId: string;
  readonly fix: (fixer: Fixer) => Fix | Fix[];
}

const parsed = parse('run();\nfirst;\nsecond;');
const FIRST = asRecord(nodeOf(parsed, 'Identifier', 'first'));
const SECOND = asRecord(nodeOf(parsed, 'Identifier', 'second'));
const REWRITE: Rewrite = {
  node: nodeOf(parsed, 'CallExpression', 'run()'),
  messageId: 'autoRunExit',
  fix: () => [],
};

function recording(reports: unknown[], then: () => void = () => undefined): Context {
  return reporterOf((descriptor: unknown): void => {
    reports.push(descriptor);
    then();
  });
}

describe('reportExitRewrite', () => {
  it('[XR-01] without a leftover use the rewrite itself is reported', () => {
    const reports: unknown[] = [];
    reportExitRewrite(recording(reports), REWRITE, []);
    expect(reports).toStrictEqual([REWRITE]);
  });

  it('[XR-02] with two leftover uses each use is reported and only the first carries the fix', () => {
    const reports: unknown[] = [];
    reportExitRewrite(recording(reports), REWRITE, [FIRST, SECOND]);
    expect(reports).toStrictEqual([
      { node: FIRST, messageId: 'fallbackExitUsage', fix: REWRITE.fix },
      { node: SECOND, messageId: 'fallbackExitUsage' },
    ]);
    expect(reports[1]).not.toHaveProperty('fix');
  });

  it('[XR-03] an error of report reaches the caller', () => {
    const reports: unknown[] = [];
    const failure = new Error('report failed');
    const context = recording(reports, () => assert.fail(failure));
    assert.throws(
      () => {
        reportExitRewrite(context, REWRITE, [FIRST, SECOND]);
      },
      (error) => error === failure,
    );
    expect(reports).toHaveLength(1);
  });
});

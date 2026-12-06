import { describe, expect, it } from '@rstest/core';
import type { Context, Fix, Fixer, Node } from '@oxlint/plugins';
import { asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';

interface Rewrite {
  readonly node: Node;
  readonly messageId: string;
  readonly fix: (fixer: Fixer) => Fix | Fix[];
}

type ReportExitRewrite = (
  context: Context,
  rewrite: Rewrite,
  leftover: readonly NodeRecord[],
) => void;

const isReportExitRewrite = (value: unknown): value is ReportExitRewrite =>
  typeof value === 'function';

async function load(): Promise<ReportExitRewrite> {
  const specifier = new URL('../../src/kit/exit-report.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found = loaded['reportExitRewrite'];
  if (!isReportExitRewrite(found)) {
    throw new Error('src/kit/exit-report.ts exports no reportExitRewrite');
  }
  return found;
}

const parsed = parse('run();\nfirst;\nsecond;');
const FIRST = asRecord(nodeOf(parsed, 'Identifier', 'first'));
const SECOND = asRecord(nodeOf(parsed, 'Identifier', 'second'));
const REWRITE: Rewrite = {
  node: nodeOf(parsed, 'CallExpression', 'run()'),
  messageId: 'autoRunExit',
  fix: () => [],
};

/** A context that records what is reported, and then does `then`. */
function recording(reports: unknown[], then: () => void = () => undefined): Context {
  return {
    report: (descriptor: unknown): void => {
      reports.push(descriptor);
      then();
    },
  } as unknown as Context;
}

describe('reportExitRewrite', () => {
  it('[XR-01] without a leftover use the rewrite itself is reported', async () => {
    const reportExitRewrite = await load();
    const reports: unknown[] = [];
    reportExitRewrite(recording(reports), REWRITE, []);
    expect(reports).toStrictEqual([REWRITE]);
  });

  it('[XR-02] with two leftover uses each use is reported and only the first carries the fix', async () => {
    const reportExitRewrite = await load();
    const reports: unknown[] = [];
    reportExitRewrite(recording(reports), REWRITE, [FIRST, SECOND]);
    expect(reports).toStrictEqual([
      { node: FIRST, messageId: 'fallbackExitUsage', fix: REWRITE.fix },
      { node: SECOND, messageId: 'fallbackExitUsage' },
    ]);
    expect(reports[1]).not.toHaveProperty('fix');
  });

  it('[XR-03] an error of report reaches the caller', async () => {
    const reportExitRewrite = await load();
    const reports: unknown[] = [];
    const failure = new Error('report failed');
    const context = recording(reports, () => {
      throw failure;
    });
    let caught: unknown;
    try {
      reportExitRewrite(context, REWRITE, [FIRST, SECOND]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(failure);
    expect(reports).toHaveLength(1);
  });
});

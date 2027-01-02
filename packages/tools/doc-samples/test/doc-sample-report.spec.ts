import { describe, expect, it } from '@rstest/core';
import type { DocSample, SampleProblem } from '../src/doc-sample-model.ts';
import {
  formatProblem,
  resultProblem,
  sortProblems,
  summaryLine,
  tscProblems,
} from '../src/doc-sample-report.ts';

const PAGE = 'packages/alpha/docs/page.md';
const NETWORK_LINE = 'doc-sample-guard: network connection refused (fetch)';

const sample = (line: number, expectedExit = 0, page = PAGE): DocSample => ({
  page,
  line,
  code: 'const a = 1;\n',
  mode: 'run',
  expectedExit,
});

const problem = (
  file: string,
  line: number,
  kind: SampleProblem['kind'] = 'exit',
  message = 'x',
): SampleProblem => ({ file, line, kind, message });

describe('doc sample report: tsc output', () => {
  const samples = [sample(3), sample(10), sample(20, 0, 'packages/beta/docs/other.md')];

  it('[DX-07] [regression] a tsc line becomes a type problem on the page line of the fence plus the sample line, with column and code', () => {
    const output = 'sample-0002.ts(3,5): error TS2322: msg\n';
    const found = tscProblems(output, samples);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      file: 'packages/beta/docs/other.md',
      line: 23,
      column: 5,
      kind: 'type',
    });
    expect(found[0]?.message).toBe('TS2322: msg');
    expect(formatProblem(found[0] ?? problem('', 0))).toBe(
      'packages/beta/docs/other.md:23:5 type TS2322: msg',
    );
    expect(tscProblems('sample-0000.ts(1,1): error TS1005: first\n', samples)[0]).toMatchObject({
      file: PAGE,
      line: 4,
    });
  });

  it('[DX-08] [regression] a tsc line that names no sample, and an indented continuation line, give one setup problem and no crash', () => {
    const output = [
      "sample-0001.ts(2,7): error TS2322: Type 'string' is not assignable to type 'number'.",
      "  The expected type comes from property 'a'.",
      "error TS5083: Cannot read file '/missing/tsconfig.json'.",
      '  indented line of the config error',
    ].join('\n');
    const found = tscProblems(output, samples);
    expect(found.map(({ kind }) => kind).toSorted()).toStrictEqual(['setup', 'type']);
    expect(found.find(({ kind }) => kind === 'setup')?.message).toBe(
      "tsc: error TS5083: Cannot read file '/missing/tsconfig.json'.",
    );
    expect(found.find(({ kind }) => kind === 'type')).toMatchObject({ file: PAGE, line: 12 });
    expect(tscProblems('', samples)).toStrictEqual([]);
    expect(tscProblems('\n  stray continuation\n', samples).length).toBeLessThanOrEqual(1);
    expect(() => tscProblems('sample-0009.ts(1,1): error TS1005: gone\n', samples)).not.toThrow();
  });
});

describe('doc sample report: results of one run', () => {
  const run = (status: number | null, stderr = '') => ({ status, stderr });

  it('[DX-09] [regression] an exit equal to the expected code gives no problem, and any other code gives an exit problem with both codes and at most 5 stderr lines, without Node noise', () => {
    expect(resultProblem(sample(3), run(0), 20_000)).toBeUndefined();
    expect(resultProblem(sample(3, 78), run(78, 'noise\n'), 20_000)).toBeUndefined();
    const stderr = [
      '(node:123) ExperimentalWarning: Type Stripping is an experimental feature',
      'ExperimentalWarning: second warning',
      'line1',
      'line2',
      'line3',
      'line4',
      'line5',
      'line6',
      'line7',
    ].join('\n');
    const failed = resultProblem(sample(3), run(1, stderr), 20_000);
    expect(failed).toMatchObject({ file: PAGE, line: 3, kind: 'exit' });
    expect(failed?.message).toBe('expected 0, got 1\n  line1\n  line2\n  line3\n  line4\n  line5');
    expect(resultProblem(sample(3, 78), run(0), 20_000)?.message).toBe('expected 78, got 0');
  });

  it('[DX-10] [regression] the network marker in stderr gives a network problem whatever the exit code is', () => {
    for (const status of [97, 0, 1]) {
      const found = resultProblem(sample(3), run(status, `before\n${NETWORK_LINE}\n`), 20_000);
      expect(found).toMatchObject({ file: PAGE, line: 3, kind: 'network' });
      expect(found?.message).toBe(
        'doc-sample-guard: network connection refused (fetch); a sample runs with no network, so use a fake or a test airlock',
      );
    }
    const expectedExit = resultProblem(sample(3, 97), run(97, NETWORK_LINE), 20_000);
    expect(expectedExit?.kind).toBe('network');
  });

  it('[DX-11] [regression] a killed child gives a timeout problem that names the limit in seconds', () => {
    const found = resultProblem(sample(3), run(null, ''), 20_000);
    expect(found).toMatchObject({ file: PAGE, line: 3, kind: 'timeout' });
    expect(found?.message).toBe(
      'the sample did not end within 20 s; make it end, or use the fake clock',
    );
  });
});

describe('doc sample report: printing', () => {
  it('[DX-12] [regression] problems print as "<page>:<line> <kind>: <message>", sorted by page then line, and the summary line counts problems, samples and pages', () => {
    const unsorted = [
      problem('packages/b/docs/a.md', 2),
      problem('packages/a/docs/z.md', 30, 'marker', 'unknown word'),
      problem('packages/a/docs/z.md', 4, 'language', 'samples are ts'),
      problem('packages/a/docs/a.md', 100, 'timeout', 'too slow'),
    ];
    const sorted = sortProblems(unsorted);
    expect(sorted.map(({ file, line }) => `${file}:${String(line)}`)).toStrictEqual([
      'packages/a/docs/a.md:100',
      'packages/a/docs/z.md:4',
      'packages/a/docs/z.md:30',
      'packages/b/docs/a.md:2',
    ]);
    expect(unsorted).toHaveLength(4);
    expect(formatProblem(problem('a.md', 7, 'marker', 'unknown word "skip"'))).toBe(
      'a.md:7 marker: unknown word "skip"',
    );
    expect(formatProblem(sorted[0] ?? problem('', 0))).toBe(
      'packages/a/docs/a.md:100 timeout: too slow',
    );
    const report = { pages: 3, samples: 5, problems: sorted, references: 0 };
    expect(summaryLine(report)).toBe('doc-samples: 4 problems in 5 samples of 3 pages');
    const cleanReport = { pages: 1, samples: 1, problems: [], references: 0 };
    expect(summaryLine(cleanReport)).toBe('doc-samples: 0 problems in 1 samples of 1 pages');
  });
});

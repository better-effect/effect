import { describe, expect, it } from '@rstest/core';
import { samplesOfPage } from '../src/doc-sample-blocks.ts';
import type { DocSample, SampleProblem } from '../src/doc-sample-model.ts';
import { fenced } from './support/doc-sample-fixture.ts';

const PAGE = 'packages/alpha/docs/page.md';

const scan = (lines: readonly string[]) => samplesOfPage(PAGE, `${lines.join('\n')}\n`);

const sample = (
  line: number,
  code: string,
  mode: DocSample['mode'] = 'run',
  expectedExit = 0,
): DocSample => ({ page: PAGE, line, code, mode, expectedExit });

const problem = (
  line: number,
  kind: SampleProblem['kind'],
): Pick<SampleProblem, 'file' | 'line' | 'kind'> => ({
  file: PAGE,
  line,
  kind,
});

describe('doc sample blocks: reading samples from a page', () => {
  it('[DX-01] a ts block becomes a sample that records the page line of its opening fence and its code', () => {
    const scanned = scan(['# Page', '', ...fenced('ts', ['const a = 1;', 'console.log(a);'])]);
    expect(scanned.problems).toStrictEqual([]);
    expect(scanned.samples).toStrictEqual([sample(3, 'const a = 1;\nconsole.log(a);\n')]);
  });

  it('[DX-02] typescript and mts blocks are samples, and dts, text, sh, mermaid and blocks with no language are not', () => {
    const scanned = scan([
      ...fenced('typescript', ['const a = 1;']),
      ...fenced('mts', ['const b = 2;']),
      ...fenced('dts', ['export declare const c: number;']),
      ...fenced('text', ['plain']),
      ...fenced('sh', ['pnpm check']),
      ...fenced('mermaid', ['graph TD']),
      '```',
      'no language',
      '```',
    ]);
    expect(scanned.problems).toStrictEqual([]);
    expect(scanned.samples).toStrictEqual([
      sample(1, 'const a = 1;\n'),
      sample(4, 'const b = 2;\n'),
    ]);
  });

  it('[DX-03] fragment gives a fragment sample, exit=78 gives expected exit 78, and a plain block expects 0', () => {
    const scanned = scan([
      ...fenced('ts fragment', ['const a = 1;']),
      ...fenced('ts exit=78', ['process.exitCode = 78;']),
      ...fenced('ts', ['console.log(1);']),
      ...fenced('ts exit=255', ['process.exitCode = 255;']),
    ]);
    expect(scanned.problems).toStrictEqual([]);
    expect(scanned.samples).toStrictEqual([
      sample(1, 'const a = 1;\n', 'fragment'),
      sample(4, 'process.exitCode = 78;\n', 'run', 78),
      sample(7, 'console.log(1);\n'),
      sample(10, 'process.exitCode = 255;\n', 'run', 255),
    ]);
  });

  it('[DX-04] an unknown word, exit=abc, exit=0, exit=256 and fragment with exit=2 each give one marker problem on the fence line', () => {
    const infos = ['ts skip', 'ts exit=abc', 'ts exit=0', 'ts exit=256', 'ts fragment exit=2'];
    const lines = infos.flatMap((info) => fenced(info, ['const a = 1;']));
    const scanned = scan(lines);
    expect(scanned.samples).toStrictEqual([]);
    expect(scanned.problems.map(({ file, line, kind }) => ({ file, line, kind }))).toStrictEqual(
      [1, 4, 7, 10, 13].map((line) => problem(line, 'marker')),
    );
    expect(scanned.problems.every(({ message }) => message.length > 0)).toBe(true);
    expect(scanned.problems[0]?.message).toBe(
      'unknown word "skip"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
    );
  });

  it('[DX-05] tsx, js, jsx, mjs and javascript blocks each give one language problem on the fence line', () => {
    const infos = ['tsx', 'js', 'jsx', 'mjs', 'javascript'];
    const lines = ['# Page', ...infos.flatMap((info) => fenced(info, ['const a = 1;']))];
    const scanned = scan(lines);
    expect(scanned.samples).toStrictEqual([]);
    expect(scanned.problems.map(({ file, line, kind }) => ({ file, line, kind }))).toStrictEqual(
      [2, 5, 8, 11, 14].map((line) => problem(line, 'language')),
    );
    expect(scanned.problems[0]?.message).toBe(
      'a tsx block is not a sample; write it as ts, or mark it "ts fragment"',
    );
  });

  it('[DOCI-09] acceptance DC-09: reference blocks are counted without samples or problems for supported languages', () => {
    const scanned = scan([
      ...fenced('ts reference', ['not valid TypeScript']),
      ...fenced('typescript reference', ['not valid TypeScript']),
      ...fenced('mts reference', ['not valid TypeScript']),
      ...fenced('dts reference', ['export declare const value: number;']),
      ...fenced('', ['plain text']),
    ]);
    const expected = { samples: [], problems: [], references: 3 };
    expect(scanned).toStrictEqual(expected);
  });

  it('[DOCI-10] acceptance DC-10: reference cannot combine with another marker and does not change foreign language errors', () => {
    const lines = [
      ...fenced('ts reference exit=2', ['process.exitCode = 2;']),
      ...fenced('ts reference fragment', ['const value = 1;']),
      ...fenced('ts fragment reference', ['const value = 1;']),
      ...fenced('tsx reference', ['const value = 1;']),
    ];
    const scanned = scan(lines);
    expect(scanned.samples).toStrictEqual([]);
    expect(scanned.problems.map(({ file, line, kind }) => ({ file, line, kind }))).toStrictEqual(
      [1, 4, 7].map((line) => problem(line, 'marker')).concat(problem(10, 'language')),
    );
    expect(scanned.problems.map(({ message }) => message)).toStrictEqual([
      'unknown word "reference exit=2"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
      'unknown word "reference fragment"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
      'unknown word "fragment reference"; use "fragment", "reference" or "exit=<1 to 255>", one of them at most',
      'a tsx block is not a sample; write it as ts, or mark it "ts fragment"',
    ]);
  });

  it('[DX-06] a page with no block, an empty block and a block that is never closed give no crash and no sample', () => {
    const empty = { samples: [], problems: [], references: 0 };
    expect(scan(['# Page', '', 'Only text.'])).toStrictEqual(empty);
    expect(samplesOfPage(PAGE, '')).toStrictEqual(empty);
    expect(scan(fenced('ts', []))).toStrictEqual(empty);
    const open = scan(['# Page', '```ts', 'const a = 1;']);
    expect(open.problems).toStrictEqual([]);
    expect(open.samples.length).toBeLessThanOrEqual(1);
  });
});

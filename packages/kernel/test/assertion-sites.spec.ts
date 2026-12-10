import { describe, expect, it } from '@rstest/core';
import { assertionSitesOf } from './support/assertion-sites.ts';
import { kernelSources } from './support/raw-sites.ts';

const SAMPLE_FILE = 'src/sample.ts';
const TOTAL_CEILING = 4;

const COUNTED_SAMPLES: readonly (readonly [string, string, number])[] = [
  ['an as assertion', 'export const a = value as string;', 1],
  ['an as unknown as chain', 'export const a = value as unknown as string;', 1],
  ['an angle-bracket assertion', 'export const a = <string>value;', 1],
  ['two assertions on two lines', 'export const a = x as A;\nexport const b = y as B;', 2],
  ['an assertion inside a call', 'run(value as string);', 1],
  ['an assertion that is read from', 'export const n = (value as string).length;', 1],
];

const IGNORED_SAMPLES: readonly (readonly [string, string])[] = [
  ['as const', "export const a = ['x'] as const;"],
  ['satisfies', 'export const a = value satisfies string;'],
  ['an import rename', "import { a as b } from './x.ts';"],
  ['a string that says as', "export const s = 'value as string';"],
  ['a comment that says as', '// value as string\nexport const a = 1;'],
  ['a type annotation', 'export const a: string = b;'],
];

const NEW_CEILINGS: readonly (readonly [string, number])[] = [
  ['src/scope.ts', 0],
  ['src/internal/join.ts', 0],
  ['src/run.ts', 0],
  ['src/op.ts', 0],
];

const KEPT_CEILINGS: readonly (readonly [string, number])[] = [
  ['src/internal/ending.ts', 1],
  ['src/named-error.ts', 2],
  ['src/internal/returned.ts', 1],
];

const sources = kernelSources();
const sitesIn = (file: string): number =>
  sources
    .filter((source) => source.file === file)
    .flatMap((source) => assertionSitesOf(source.file, source.text)).length;

describe('type assertion sites', () => {
  for (const [label, text, count] of COUNTED_SAMPLES) {
    it(`[regression] the detector counts ${label}`, () => {
      expect(assertionSitesOf(SAMPLE_FILE, text)).toHaveLength(count);
    });
  }

  for (const [label, text] of IGNORED_SAMPLES) {
    it(`[regression] the detector ignores ${label}`, () => {
      expect(assertionSitesOf(SAMPLE_FILE, text)).toEqual([]);
    });
  }

  it('[regression] the detector reports the line where the assertion starts', () => {
    const text = ['export const a = 1;', '', 'export const b = value as string;'].join('\n');
    expect(assertionSitesOf(SAMPLE_FILE, text)).toEqual([{ file: SAMPLE_FILE, line: 3 }]);
  });

  for (const [file, ceiling] of NEW_CEILINGS) {
    it(`[regression] ${file} holds at most ${String(ceiling)} type assertions`, () => {
      expect(sources.some((source) => source.file === file)).toBe(true);
      expect(sitesIn(file)).toBeLessThanOrEqual(ceiling);
    });
  }

  for (const [file, ceiling] of KEPT_CEILINGS) {
    it(`[regression] ${file} holds at most ${String(ceiling)} type assertions`, () => {
      expect(sources.some((source) => source.file === file)).toBe(true);
      expect(sitesIn(file)).toBeLessThanOrEqual(ceiling);
    });
  }

  it('[regression] the kernel sources hold at most the assertions that the kernel decisions still need', () => {
    const total = sources.flatMap((source) => assertionSitesOf(source.file, source.text)).length;
    expect(total).toBeLessThanOrEqual(TOTAL_CEILING);
  });
});

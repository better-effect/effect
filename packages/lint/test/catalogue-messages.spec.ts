import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { checkFixFormat, exportsOf, loadApiReports } from './support/catalogue-fix-format.ts';
import type { ApiReports, FixFormatFinding, FormatRow } from './support/catalogue-fix-format.ts';

const FAKE_REPORTS: ApiReports = new Map([['schema', new Set(['decode', 'ParseError'])]]);

function rowOf(id: string, ...fixes: readonly string[]): FormatRow {
  return {
    id,
    messages: Object.fromEntries(
      fixes.map((fix, index) => [`m${String(index + 1)}`, { what: 'x', fix }]),
    ),
  };
}

function findingsOf(...fixes: readonly string[]): readonly FixFormatFinding[] {
  return checkFixFormat([rowOf('demo', ...fixes)], FAKE_REPORTS);
}

function reasonsOf(...fixes: readonly string[]): readonly string[] {
  return findingsOf(...fixes).map((finding) => finding.reason);
}

function detailsOf(...fixes: readonly string[]): readonly string[] {
  return findingsOf(...fixes).map((finding) => finding.detail);
}

const API_REPORT = [
  '## API Report File for "@better-effect/demo"',
  '',
  '```ts',
  "import { hiddenImport } from '@better-effect/kernel';",
  'export function run(): void;',
  'export declare const LIMIT: number;',
  'export class Box {}',
  'export interface Shape {}',
  'export type Id = string;',
  'export enum Mode {}',
  'export { a, b as c }',
  'export type { T }',
  '// export function hidden(): void;',
  '```',
].join('\n');

describe('catalogue fix format: one action', () => {
  it('[DL-456][FF-01] [regression] a single step with exact code has no finding', () => {
    expect(findingsOf('Put `await` in front of it')).toEqual([]);
  });

  it('[DL-456][FF-02] [regression] a step that ends in the guide link form has no finding', () => {
    expect(
      findingsOf('Write `times` and `delay` in the retry options by hand; see `#retry`'),
    ).toEqual([]);
  });

  it('[DL-456][FF-03] [regression] steps joined by a comma, then and and have no finding', () => {
    expect(findingsOf('Add `a`, then run `b` and read `c`')).toEqual([]);
  });

  it('[DL-456][FF-04] [regression] steps joined by a semicolon have no finding', () => {
    expect(findingsOf('Write `a`; read `b`')).toEqual([]);
  });

  it('[DL-456][FF-05] [regression] a choice with or outside a code span is reported', () => {
    expect(reasonsOf('Put `await` or `return` in front of it')).toEqual(['or']);
  });

  it('[DL-456][FF-06] [regression] the word or inside a code span is not a choice', () => {
    expect(findingsOf('Use `orElse`')).toEqual([]);
  });

  it('[DL-456][FF-07] [regression] words that only contain or are not a choice', () => {
    expect(findingsOf('Return the error for the `op`')).toEqual([]);
  });

  it('[DL-456][FF-08] [regression] a capital Or at the start of a sentence is a choice', () => {
    expect(reasonsOf('Add `x`. Or add `y`')).toEqual(['or']);
  });

  it('[DL-456][FF-09] [regression] and/or is a choice', () => {
    expect(reasonsOf('Add `x` and/or `y`')).toEqual(['or']);
  });

  it('[DL-456][FF-10] [regression] otherwise and either are choices, reported once per message', () => {
    expect(reasonsOf('Use `x`, otherwise use `y`', 'Use either `x` or `y`')).toEqual(['or', 'or']);
    expect(findingsOf('Use either `x` or `y`').map((finding) => finding.messageId)).toEqual(['m1']);
  });
});

describe('catalogue fix format: exact code', () => {
  it('[DL-456][FF-11] [regression] a fix with no code span is reported', () => {
    expect(reasonsOf("Declare it in the op's spec")).toEqual(['no-code']);
  });

  it('[DL-456][FF-12] [regression] the guide link does not count as code', () => {
    expect(reasonsOf('Rewrite it by hand; see `#imports`')).toEqual(['no-code']);
  });

  it('[DL-456][FF-13] [regression] an empty fix and a fix of spaces give only empty-fix', () => {
    expect(reasonsOf('', '   ')).toEqual(['empty-fix', 'empty-fix']);
  });
});

describe('catalogue fix format: guide link form', () => {
  it('[DL-456][FF-14] [regression] a link in the middle of the fix is reported', () => {
    expect(reasonsOf('Write `x`; see `#a`; then add `y`')).toEqual(['guide-not-last']);
  });

  it('[DL-456][FF-15] [regression] a dot after the link is reported', () => {
    expect(reasonsOf('Write `x`; see `#a`.')).toEqual(['guide-not-last']);
  });

  it('[DL-456][FF-16] [regression] two links are reported', () => {
    expect(reasonsOf('Write `x`; see `#a`; see `#b`')).toEqual(['guide-not-last']);
  });

  it('[DL-456][FF-17] [regression] one message with several problems lists them in a fixed order', () => {
    expect(reasonsOf('Use `a` or `b`, then add `x`; see `#a`; see `#b`')).toEqual([
      'or',
      'guide-not-last',
    ]);
  });

  it('[DL-456][FF-28] [regression] words between see and the link are reported', () => {
    expect(reasonsOf('Rewrite `x` by hand; see the guide section `#a`')).toEqual([
      'guide-not-last',
    ]);
  });

  it('[DL-456][FF-29] [regression] a placeholder anchor is a link and the old form is reported twice', () => {
    expect(reasonsOf('Rewrite it by hand; see the guide section `#{{anchor}}`')).toEqual([
      'no-code',
      'guide-not-last',
    ]);
    expect(findingsOf('Rewrite `{{api}}` by hand; see `#{{anchor}}`')).toEqual([]);
  });

  it('[DL-456][FF-30] [regression] other text next to a link is reported only when the link is not last', () => {
    expect(findingsOf('Write `x` (DL-221); see `#a`')).toEqual([]);
    expect(reasonsOf('Write `x`, see `#a` for the form, then add `y`')).toEqual(['guide-not-last']);
  });
});

describe('catalogue fix format: exports that exist', () => {
  it('[DL-456][FF-18] [regression] a call of an exported name from a known package has no finding', () => {
    expect(findingsOf('Write `decode(schema)(input)` from `@better-effect/schema`')).toEqual([]);
  });

  it('[DL-456][FF-19] [regression] a call of a name that the package does not export is reported', () => {
    expect(reasonsOf('Write `nope(x)` from `@better-effect/schema`')).toEqual(['unknown-export']);
    expect(detailsOf('Write `nope(x)` from `@better-effect/schema`')).toEqual(['nope']);
  });

  it('[DL-456][FF-20] [regression] a bare exported name passes and a missing one is reported', () => {
    expect(findingsOf('Write `ParseError` from `@better-effect/schema`')).toEqual([]);
    expect(detailsOf('Write `Missing` from `@better-effect/schema`')).toEqual(['Missing']);
  });

  it('[DL-456][FF-21] [regression] a package without an API report is reported by name', () => {
    expect(reasonsOf('Write `x()` from `@better-effect/ghost`')).toEqual(['unknown-package']);
    expect(detailsOf('Write `x()` from `@better-effect/ghost`')).toEqual(['@better-effect/ghost']);
  });

  it('[DL-456][FF-22] [regression] a package name with no from is not tested', () => {
    expect(findingsOf("Key it by `Symbol.for('@better-effect/<pkg>/<name>')`")).toEqual([]);
  });

  it('[DL-456][FF-23] [regression] an import list is tested name by name', () => {
    const fix = "Add `import { decode, nope } from '@better-effect/schema'`";
    expect(reasonsOf(fix)).toEqual(['unknown-export']);
    expect(detailsOf(fix)).toEqual(['nope']);
  });

  it('[DL-456][FF-24] [regression] findings follow row, message and reason order and carry the ids', () => {
    const rows = [
      rowOf(
        'first',
        'Use `a` or `b`; see `#x`; see `#y`',
        'Add `nope()` from `@better-effect/schema`',
      ),
      rowOf('second', 'Declare it'),
    ];

    expect(checkFixFormat(rows, FAKE_REPORTS)).toEqual([
      { rule: 'first', messageId: 'm1', reason: 'or', detail: '' },
      { rule: 'first', messageId: 'm1', reason: 'guide-not-last', detail: '' },
      { rule: 'first', messageId: 'm2', reason: 'unknown-export', detail: 'nope' },
      { rule: 'second', messageId: 'm1', reason: 'no-code', detail: '' },
    ]);
  });
});

describe('catalogue fix format: API reports', () => {
  it('[DL-456][FF-25] [regression] exportsOf reads declarations and export lists and skips comments', () => {
    const names = exportsOf(API_REPORT);

    expect([...names].toSorted()).toEqual([
      'Box',
      'Id',
      'LIMIT',
      'Mode',
      'Shape',
      'T',
      'a',
      'c',
      'run',
    ]);
    expect(names.has('hidden')).toBe(false);
    expect(names.has('hiddenImport')).toBe(false);
  });

  it('[DL-456][FF-26] [regression] loadApiReports reads the reports of the repository packages', () => {
    const reports = loadApiReports();

    expect(reports.get('kernel')?.has('settle')).toBe(true);
    expect(reports.get('core')?.has('NamedError')).toBe(true);
    expect(reports.get('schema')?.has('decode')).toBe(true);
    expect(reports.has('ghost')).toBe(false);
  });
});

describe('catalogue fix format: the shipped catalogue', () => {
  it('[DL-456][FF-27] every message of the catalogue has one action, exact code and a valid guide link', () => {
    const listed = checkFixFormat(CATALOGUE, loadApiReports()).map(
      ({ rule, messageId, reason, detail }) =>
        `${rule}.${messageId}: ${reason}${detail === '' ? '' : ` ${detail}`}`,
    );

    expect(listed).toEqual([]);
  });
});

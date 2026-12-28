import { describe, expect, it } from '@rstest/core';
import { checkFixFormat, exportsOf } from './support/catalogue-fix-format.ts';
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
    expect(findingsOf('Put `await` in front of it')).toStrictEqual([]);
  });

  it('[DL-456][FF-02] [regression] a step that ends in the guide link form has no finding', () => {
    expect(
      findingsOf('Write `times` and `delay` in the retry options by hand; see `#retry`'),
    ).toStrictEqual([]);
  });

  it('[DL-456][FF-03] [regression] steps joined by a comma, the word then and the word and have no finding', () => {
    expect(findingsOf('Add `a`, then run `b` and read `c`')).toStrictEqual([]);
  });

  it('[DL-456][FF-04] [regression] steps joined by a semicolon have no finding', () => {
    expect(findingsOf('Write `a`; read `b`')).toStrictEqual([]);
  });

  it('[DL-456][FF-05] [regression] a choice with or outside a code span is reported', () => {
    expect(reasonsOf('Put `await` or `return` in front of it')).toStrictEqual(['or']);
  });

  it('[DL-456][FF-06] [regression] the word or inside a code span is not a choice', () => {
    expect(findingsOf('Use `orElse`')).toStrictEqual([]);
  });

  it('[DL-456][FF-07] [regression] words that only contain or are not a choice', () => {
    expect(findingsOf('Return the error for the `op`')).toStrictEqual([]);
  });

  it('[DL-456][FF-08] [regression] a capital Or at the start of a sentence is a choice', () => {
    expect(reasonsOf('Add `x`. Or add `y`')).toStrictEqual(['or']);
  });

  it('[DL-456][FF-09] [regression] and/or is a choice', () => {
    expect(reasonsOf('Add `x` and/or `y`')).toStrictEqual(['or']);
  });

  it('[DL-456][FF-10] [regression] otherwise and either are choices, reported once per message', () => {
    expect(reasonsOf('Use `x`, otherwise use `y`', 'Use either `x` or `y`')).toStrictEqual([
      'or',
      'or',
    ]);
    expect(findingsOf('Use either `x` or `y`').map((finding) => finding.messageId)).toStrictEqual([
      'm1',
    ]);
  });
});

describe('catalogue fix format: exact code', () => {
  it('[DL-456][FF-11] [regression] a fix with no code span is reported', () => {
    expect(reasonsOf("Declare it in the op's spec")).toStrictEqual(['no-code']);
  });

  it('[DL-456][FF-12] [regression] the guide link does not count as code', () => {
    expect(reasonsOf('Rewrite it by hand; see `#imports`')).toStrictEqual(['no-code']);
  });

  it('[DL-456][FF-13] [regression] an empty fix and a fix of spaces give only empty-fix', () => {
    expect(reasonsOf('', '   ')).toStrictEqual(['empty-fix', 'empty-fix']);
  });
});

describe('catalogue fix format: guide link form', () => {
  it('[DL-456][FF-14] [regression] a link in the middle of the fix is reported', () => {
    expect(reasonsOf('Write `x`; see `#a`; then add `y`')).toStrictEqual(['guide-not-last']);
  });

  it('[DL-456][FF-15] [regression] a dot after the link is reported', () => {
    expect(reasonsOf('Write `x`; see `#a`.')).toStrictEqual(['guide-not-last']);
  });

  it('[DL-456][FF-16] [regression] two links are reported', () => {
    expect(reasonsOf('Write `x`; see `#a`; see `#b`')).toStrictEqual(['guide-not-last']);
  });

  it('[DL-456][FF-17] [regression] one message with several problems lists them in a fixed order', () => {
    expect(reasonsOf('Use `a` or `b`, then add `x`; see `#a`; see `#b`')).toStrictEqual([
      'or',
      'guide-not-last',
    ]);
  });

  it('[DL-456][FF-28] [regression] words between see and the link are reported', () => {
    expect(reasonsOf('Rewrite `x` by hand; see the guide section `#a`')).toStrictEqual([
      'guide-not-last',
    ]);
  });

  it('[DL-456][FF-29] [regression] a placeholder anchor is a link and the old form is reported twice', () => {
    expect(reasonsOf('Rewrite it by hand; see the guide section `#{{anchor}}`')).toStrictEqual([
      'no-code',
      'guide-not-last',
    ]);
    expect(findingsOf('Rewrite `{{api}}` by hand; see `#{{anchor}}`')).toStrictEqual([]);
  });

  it('[DL-456][FF-30] [regression] other text next to a link is reported only when the link is not last', () => {
    expect(findingsOf('Write `x` (DL-221); see `#a`')).toStrictEqual([]);
    expect(reasonsOf('Write `x`, see `#a` for the form, then add `y`')).toStrictEqual([
      'guide-not-last',
    ]);
  });
});

describe('catalogue fix format: a guide link that is a full address', () => {
  it('[FF-34] [regression] one address at the end has no finding @DL-456', () => {
    expect(findingsOf('Write `x`. Guide: https://example.com/guide#a-b')).toStrictEqual([]);
  });

  it('[FF-35] [regression] an address in the middle of the fix is reported @DL-456', () => {
    expect(reasonsOf('Write `x`. Guide: https://example.com/a. Then add `y`')).toStrictEqual([
      'guide-not-last',
    ]);
  });

  it('[FF-36] [regression] a dot after the address is reported @DL-456', () => {
    expect(reasonsOf('Write `x`. Guide: https://example.com/a.')).toStrictEqual(['guide-not-last']);
  });

  it('[FF-37] [regression] two links are reported, also when one is an anchor @DL-456', () => {
    expect(
      reasonsOf(
        'Write `x`. Guide: https://example.com/a Guide: https://example.com/b',
        'Write `x`. Guide: https://example.com/a; see `#b`',
      ),
    ).toStrictEqual(['guide-not-last', 'guide-not-last']);
  });

  it('[FF-38] [regression] the word or inside an address is not a choice @DL-456', () => {
    expect(findingsOf('Write `x`. Guide: https://example.com/this-or-that')).toStrictEqual([]);
  });

  it('[FF-39] [regression] an address inside a code span is not a guide link @DL-456', () => {
    expect(findingsOf('Write `Guide: https://example.com/a` in the page, add `y`')).toStrictEqual(
      [],
    );
  });
});

describe('catalogue fix format: the edges of a full address', () => {
  it('[FF-40] [regression] a second link that touches the first address is reported @DL-456', () => {
    expect(
      reasonsOf(
        'Write `x`. Guide: https://example.com/a—Guide: https://example.com/b',
        'Write `x`. Guide: https://example.com/a,Guide: https://example.com/b',
        'Write `x`. Guide: http://example.com/a;Guide: https://example.com/b',
      ),
    ).toStrictEqual(['guide-not-last', 'guide-not-last', 'guide-not-last']);
  });

  it('[FF-41] [regression] code between the label and the address makes no guide link @DL-456', () => {
    expect(findingsOf('Write `x`. Guide:`y`https://example.com/a then add `z`')).toStrictEqual([]);
  });

  it('[FF-42] [regression] an address before a code span that holds an address is reported @DL-456', () => {
    const fix = 'Write `x`. Guide: https://example.com/a, then add `Guide: https://example.com/b`';
    expect(reasonsOf(fix)).toStrictEqual(['guide-not-last']);
  });

  it('[FF-43] [regression] code that touches the end of the address is reported @DL-456', () => {
    expect(reasonsOf('Write `x`. Guide: https://example.com/a`y`')).toStrictEqual([
      'guide-not-last',
    ]);
  });

  it('[FF-44] [regression] the word or in an address after code is a choice @DL-456', () => {
    expect(reasonsOf('Write `x`. Guide:`y`https://example.com/this-or-that')).toStrictEqual(['or']);
  });

  it('[FF-45] [regression] the word or inside a second address is not a choice @DL-456', () => {
    const fix = 'Write `x`. Guide: https://example.com/a,Guide: https://example.com/this-or-that';
    expect(reasonsOf(fix)).toStrictEqual(['guide-not-last']);
  });

  it('[FF-46] [regression] a choice before the address is reported @DL-456', () => {
    expect(reasonsOf('Write `x` or `y`. Guide: https://example.com/a')).toStrictEqual(['or']);
  });

  it('[FF-47] [regression] a label with an address that has no host is reported @DL-456', () => {
    expect(
      reasonsOf('Write `x`. Guide: https://`host`/a', 'Write `x`. Guide: https://'),
    ).toStrictEqual(['guide-not-last', 'guide-not-last']);
  });

  it('[FF-48] [regression] a bare address and another label are not a guide link @DL-456', () => {
    expect(
      findingsOf(
        'Write `x` at https://example.com/a, then add `y`',
        'Write `x`. MyGuide: https://example.com/a, then add `y`',
      ),
    ).toStrictEqual([]);
  });

  it('[FF-49] [regression] a label that is glued to the first address is reported @DL-456', () => {
    const fix = 'Write `x`. Guide: https://example.com/aGuide: https://example.com/b';
    expect(reasonsOf(fix)).toStrictEqual(['guide-not-last']);
  });

  it('[FF-50] the word or in an address after a glued label is not a choice @DL-456', () => {
    expect(
      reasonsOf(
        'Write `x`. Guide: https://example.com/aGuide: https://example.com/this-or-that',
        'Write `x`. Guide: http://example.com/aGuide: http://example.com/either',
        'Write `x`. Guide: https://example.com/1Guide: https://example.com/otherwise',
        'Write `x`. Guide: https://example.com/aGuide: https://example.com/bGuide: https://example.com/or',
      ),
    ).toStrictEqual(['guide-not-last', 'guide-not-last', 'guide-not-last', 'guide-not-last']);
  });

  it('[FF-51] a query, fragment, path or port does not stand in for the host @DL-456', () => {
    expect(
      reasonsOf(
        'Write `x`. Guide: https://?q=1',
        'Write `x`. Guide: http://#anchor',
        'Write `x`. Guide: https:///a',
        'Write `x`. Guide: https://:443/a',
        'Write `x`. Guide: https://user@/a',
      ),
    ).toStrictEqual([
      'guide-not-last',
      'guide-not-last',
      'guide-not-last',
      'guide-not-last',
      'guide-not-last',
    ]);
  });

  it('[FF-52] [regression] a host with a query, fragment, port or user has no finding @DL-456', () => {
    expect(
      findingsOf(
        'Write `x`. Guide: https://example.com?q=1',
        'Write `x`. Guide: http://example.com#anchor',
        'Write `x`. Guide: https://example.com:443',
        'Write `x`. Guide: https://user@example.com/a',
        'Write `x`. Guide: http://[::1]:3000/a',
      ),
    ).toStrictEqual([]);
  });
});

describe('catalogue fix format: exports that exist', () => {
  it('[DL-456][FF-18] [regression] a call of an exported name from a known package has no finding', () => {
    expect(findingsOf('Write `decode(schema)(input)` from `@better-effect/schema`')).toStrictEqual(
      [],
    );
  });

  it('[DL-456][FF-19] [regression] a call of a name that the package does not export is reported', () => {
    expect(reasonsOf('Write `nope(x)` from `@better-effect/schema`')).toStrictEqual([
      'unknown-export',
    ]);
    expect(detailsOf('Write `nope(x)` from `@better-effect/schema`')).toStrictEqual(['nope']);
  });

  it('[DL-456][FF-20] [regression] a bare exported name passes and a missing one is reported', () => {
    expect(findingsOf('Write `ParseError` from `@better-effect/schema`')).toStrictEqual([]);
    expect(detailsOf('Write `Missing` from `@better-effect/schema`')).toStrictEqual(['Missing']);
  });

  it('[DL-456][FF-21] [regression] a package without an API report is reported by name', () => {
    expect(reasonsOf('Write `x()` from `@better-effect/ghost`')).toStrictEqual(['unknown-package']);
    expect(detailsOf('Write `x()` from `@better-effect/ghost`')).toStrictEqual([
      '@better-effect/ghost',
    ]);
  });

  it('[DL-456][FF-22] [regression] a package name with no from is not tested', () => {
    expect(findingsOf("Key it by `Symbol.for('@better-effect/<pkg>/<name>')`")).toStrictEqual([]);
  });

  it('[DL-456][FF-23] [regression] an import list is tested name by name', () => {
    const fix = "Add `import { decode, nope } from '@better-effect/schema'`";
    expect(reasonsOf(fix)).toStrictEqual(['unknown-export']);
    expect(detailsOf(fix)).toStrictEqual(['nope']);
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

    expect(checkFixFormat(rows, FAKE_REPORTS)).toStrictEqual([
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

    expect([...names].toSorted()).toStrictEqual([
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
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

import { scanTestIds } from '../test-id-map.ts';
import type { TestIdMention } from '../test-id-map.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SPEC_FILE = 'packages/lint/test/rules/x.spec.ts';
const PRELUDE = [
  "import { describe, it, test } from '@rstest/core';",
  "import { runRuleCases } from '../harness.ts'; const fn = (): void => {};",
  '',
].join('\n');
const CASES = '{ valid: [CASE], invalid: [] }';
const ESLINT = "{ hosts: ['eslint'] }";

function harness(cases = CASES, options = ESLINT, name = "'a-rule'"): string {
  return `runRuleCases(${name}, rule, ${cases}, ${options});`;
}

function mentionsOf(source: string, withPrelude = true): readonly TestIdMention[] {
  return scanTestIds((withPrelude ? PRELUDE : '') + source, SPEC_FILE);
}

function rows(source: string, withPrelude = true): readonly string[] {
  return mentionsOf(source, withPrelude).map(
    (mention) => `${mention.id} ${mention.kind} ${String(mention.proves)}`,
  );
}

function rowsOfEach(
  sources: readonly string[],
  withPrelude = true,
): readonly (readonly string[])[] {
  return sources.map((source) => rows(source, withPrelude));
}

function same<T>(count: number, value: T): readonly T[] {
  return Array.from({ length: count }, () => value);
}

describe('test-id map of lint rule specs', () => {
  it('[TM-01] a bracketed title of a test that runs is one proving mention', () => {
    expect(mentionsOf("it('[a-rule] reports x', () => {});")).toEqual([
      { id: 'a-rule', file: SPEC_FILE, line: 3, kind: 'title', proves: true },
    ]);
  });

  it('[TM-02] the other title forms prove too', () => {
    const single = [
      "test('[a-rule] x', fn);",
      "it.only('[a-rule] x', fn);",
      "it.concurrent('[a-rule] x', fn);",
      'it(`[a-rule] ${label}`, fn);',
    ];
    const lines = (source: string): readonly string[] =>
      mentionsOf(source).map(
        (mention) =>
          `${mention.id} ${mention.kind} ${String(mention.proves)} ${String(mention.line)}`,
      );
    expect(single.map(lines)).toEqual(same(single.length, ['a-rule title true 3']));
    expect(lines("\nit('[a-rule][b-rule] x', fn);")).toEqual([
      'a-rule title true 4',
      'b-rule title true 4',
    ]);
  });

  it('[TM-03] text outside titles is never read (invalid)', () => {
    const sources = [
      '// [a-rule] reports x',
      '/*\n * [a-rule] reports x\n */',
      "const label = '[a-rule]';",
      'it(`[${name}] x`, fn);',
      "it('[a-rule:3] x', fn);",
      "it('[A-Rule] x', fn);",
      "it('[T-1384] x', fn);",
      "it('[B-core-01] x', fn);",
    ];
    expect(rowsOfEach(sources)).toEqual(same(sources.length, []));
  });

  it('[TM-04] a skipped, todo or callback-less test does not prove (invalid)', () => {
    const sources = ["it.skip('[a-rule] x', fn);", "it.todo('[a-rule] x');", "it('[a-rule] x');"];
    expect(rowsOfEach(sources)).toEqual(same(sources.length, ['a-rule title false']));
  });

  it('[TM-05] a skipped suite reaches every nested call (invalid)', () => {
    const source = [
      "describe.skip('[a-rule] s', () => {",
      "  it('[b-rule] x', fn);",
      `  ${harness(CASES, ESLINT, "'c-rule'")}`,
      '});',
    ].join('\n');
    expect(rows(source)).toEqual([
      'a-rule title false',
      'b-rule title false',
      'c-rule harness false',
    ]);
  });

  it('[TM-06] a suite title proves only when the suite registers a test', () => {
    const sources = [
      "describe('[a-rule] s', () => {});",
      "describe('[b-rule] s', () => { it.skip('x', fn); });",
      "describe('[c-rule] s', () => { it('x', fn); });",
      `describe('[d-rule] s', () => { ${harness(CASES, ESLINT, "'d-rule'")} });`,
    ];
    expect(rowsOfEach(sources)).toEqual([
      ['a-rule title false'],
      ['b-rule title false'],
      ['c-rule title true'],
      ['d-rule title true', 'd-rule harness true'],
    ]);
  });

  it('[TM-07] a harness call with an active host and cases proves', () => {
    const source = [
      'const valid = [CASE];',
      'const more = [CASE];',
      'const invalid = [...more];',
      "const BOTH = { hosts: ['eslint', 'oxlint'] } as const;",
      harness('{ valid, invalid }', 'BOTH'),
    ].join('\n');
    expect(mentionsOf(source)).toEqual([
      { id: 'a-rule', file: SPEC_FILE, line: 7, kind: 'harness', proves: true },
    ]);
    const hosts = [
      harness(CASES, "{ hosts: ['oxlint'] }"),
      harness('{ valid: [], invalid: [CASE] }', "{ hosts: ['eslint'], typed: true }"),
    ];
    expect(rowsOfEach(hosts)).toEqual(same(hosts.length, ['a-rule harness true']));
    const spreadOnly = `const more = [CASE];\n${harness('{ valid: [], invalid: [...more] }')}`;
    expect(rows(spreadOnly)).toEqual(['a-rule harness true']);
  });

  it('[TM-08] a harness call with no active host or no known case does not prove (invalid)', () => {
    const sources = [
      harness('{ valid: [], invalid: [] }'),
      `const empty = [];\n${harness('{ valid: empty, invalid: [...empty] }')}`,
      harness('{ valid: makeCases(), invalid: [] }'),
      `import { importedCases } from './cases.ts';\n${harness('{ valid: importedCases, invalid: [] }')}`,
      harness(CASES, "{ hosts: ['oxlint'], typed: true }"),
      harness(CASES, '{ hosts: [] }'),
    ];
    expect(rowsOfEach(sources)).toEqual(same(sources.length, ['a-rule harness false']));
  });

  it('[TM-09] a harness label that is not an exact id gives no mention (invalid)', () => {
    const sources = [
      harness(CASES, ESLINT, "'a-rule (typed)'"),
      `const NAME = 'a-rule';\n${harness(CASES, ESLINT, 'NAME')}`,
      harness(CASES, ESLINT, '`a-${kind}`'),
    ];
    expect(rowsOfEach(sources)).toEqual(same(sources.length, []));
  });

  it('[TM-10] a call outside the registration boundary does not prove (invalid)', () => {
    const titles = [
      "function unused() { it('[a-rule] x', fn); }",
      "it('outer', () => { it('[a-rule] x', fn); });",
      "if (flag) { it('[a-rule] x', fn); }",
      "for (const item of list) { it('[a-rule] x', fn); }",
      "flag && it('[a-rule] x', fn);",
    ];
    expect(rowsOfEach(titles)).toEqual(same(titles.length, ['a-rule title false']));
    expect(rows(`const later = () => ${harness()}`)).toEqual(['a-rule harness false']);
    expect(rows("describe('[b-rule] s', () => { function helper() { it('x', fn); } });")).toEqual([
      'b-rule title false',
    ]);
  });

  it('[TM-11] broken syntax and cyclic spreads end without a throw (exceptional)', () => {
    expect(() => mentionsOf("it('[a-rule] x', () => {")).not.toThrow();
    const cycles = [
      `const loop = [...loop];\n${harness('{ valid: loop, invalid: [] }')}`,
      `const left = [...right];\nconst right = [...left];\n${harness('{ valid: left, invalid: right }')}`,
    ];
    expect(rowsOfEach(cycles)).toEqual(same(cycles.length, ['a-rule harness false']));
  });

  it('[TM-12] the harness forms of the repository are understood', () => {
    const pins = [
      ['migrate-run', 'migrate-run'],
      ['no-floating-op', 'no-floating-op'],
      ['migrate-emitted-name-aliases', 'migrate-combinators'],
    ] as const;
    for (const [name, id] of pins) {
      const file = `packages/lint/test/rules/${name}.spec.ts`;
      const proofs = scanTestIds(readFileSync(path.join(REPO_ROOT, file), 'utf8'), file)
        .filter((mention) => mention.id === id && mention.kind === 'harness')
        .map((mention) => mention.proves);
      expect(proofs).toContain(true);
    }
  });

  it('[TM-13] only supported registration forms prove (invalid)', () => {
    const titles = [
      "it('[a-rule] x', { timeout: 1 });",
      "it('[a-rule] x', makeBody());",
      "import { importedBody } from './bodies.ts';\nit('[a-rule] x', importedBody);",
      "it.unknown('[a-rule] x', fn);",
      "describe('s', (it) => { it('[a-rule] x', fn); });",
    ];
    expect(rowsOfEach(titles)).toEqual(same(titles.length, ['a-rule title false']));
    expect(
      rows(`function wrap(runRuleCases: unknown) { return runRuleCases; }\n${harness()}`),
    ).toEqual(['a-rule harness false']);
    const unbound = [
      "it('[a-rule] x', () => {});",
      "import type { it } from '@rstest/core';\nit('[a-rule] x', () => {});",
      "import { type it } from '@rstest/core';\nit('[a-rule] x', () => {});",
    ];
    expect(rowsOfEach(unbound, false)).toEqual(same(unbound.length, ['a-rule title false']));
    expect(
      rows(`import { runRuleCases } from '../other/harness.ts';\n${harness()}`, false),
    ).toEqual(['a-rule harness false']);
    const controls = [
      'function body() {}',
      "it.concurrent('[c-rule] x', () => {});",
      "it('[d-rule] x', body);",
      "it('[e-rule] x', fn);",
    ].join('\n');
    expect(rows(controls)).toEqual(['c-rule title true', 'd-rule title true', 'e-rule title true']);
    expect(rows("import { it as check } from '@rstest/core';\ncheck('[f-rule] x', fn);")).toEqual(
      [],
    );
  });

  it('[TM-14] focused tests follow the focus rules of the runner', () => {
    const sources = [
      ["it.only('[a-rule] x', fn);", "it('[b-rule] y', fn);", harness(CASES, ESLINT, "'c-rule'")],
      ["describe.only('[d-rule] s', () => { it('[e-rule] x', fn); });", "it('[f-rule] y', fn);"],
      [
        "describe('[g-rule] s', () => { it.only('[h-rule] x', fn); it('[i-rule] y', fn); });",
        "it('[j-rule] z', fn);",
      ],
      [
        "describe.skip('[k-rule] s', () => { it.only('[l-rule] x', fn); });",
        "it('[m-rule] y', fn);",
      ],
    ].map((lines) => lines.join('\n'));
    expect(rowsOfEach(sources)).toEqual([
      ['a-rule title true', 'b-rule title false', 'c-rule harness false'],
      ['d-rule title true', 'e-rule title true', 'f-rule title false'],
      ['g-rule title true', 'h-rule title true', 'i-rule title false', 'j-rule title false'],
      ['k-rule title false', 'l-rule title false', 'm-rule title false'],
    ]);
  });

  it('[TM-15] an only call in a branch leaves the whole file without proof (invalid, #906)', () => {
    const source = [
      "if (true) { it.only('[branch-rule] focused', fn); }",
      "it('[sibling-rule] ordinary', fn);",
      harness(CASES, ESLINT, "'other-rule'"),
      "describe('[suite-rule] s', () => { it('x', fn); });",
    ].join('\n');
    expect(rows(source)).toEqual([
      'branch-rule title false',
      'sibling-rule title false',
      'other-rule harness false',
      'suite-rule title false',
    ]);
    const focused = [
      "it.only('[kept-rule] y', fn);",
      "if (true) { it.only('[branch-rule] x', fn); }",
    ];
    expect(rows(focused.join('\n'))).toEqual(['kept-rule title false', 'branch-rule title false']);
  });

  it('[TM-16] an only call in any other position that is not modelled does the same (invalid, #906)', () => {
    const unmodelled = [
      "function helper() { it.only('x', fn); }",
      "it('outer', () => { it.only('x', fn); });",
      "flag && it.only('x', fn);",
      "for (const item of list) { it.only('x', fn); }",
      "if (flag) { describe.only('s', () => {}); }",
      "describe('s', () => { const later = () => test.only('x', fn); });",
      "describe.skip('s', () => { function helper() { it.only('x', fn); } });",
    ];
    const sources = unmodelled.map((line) => `${line}\nit('[sibling-rule] y', fn);`);
    expect(rowsOfEach(sources)).toEqual(same(sources.length, ['sibling-rule title false']));
  });

  it('[TM-17] a file without an only call keeps its proofs (#906)', () => {
    const source = [
      "if (flag) { it('[branch-rule] x', fn); }",
      "function helper() { it.concurrent('y', fn); }",
      'const code = "it.only(\'y\', fn)";',
      "if (flag) { schema.only('y'); }",
      "it('[sibling-rule] y', fn);",
      harness(CASES, ESLINT, "'other-rule'"),
    ].join('\n');
    expect(rows(source)).toEqual([
      'branch-rule title false',
      'sibling-rule title true',
      'other-rule harness true',
    ]);
  });

  it('[TM-3127-1] [regression] an only call on a namespace or renamed import leaves the file without proof only when the runner is imported', () => {
    const sources = [
      "import * as runner from '@rstest/core';\nif (flag) { runner.only('x', fn); }\nit('[sibling-rule] y', fn);",
      "import { it as runner } from '@rstest/core';\nif (flag) { runner.only('x', fn); }\nit('[sibling-rule] y', fn);",
      "import * as runner from './runner.ts';\nif (flag) { runner.only('x', fn); }\nit('[sibling-rule] y', fn);",
      "import { it as runner } from './runner.ts';\nif (flag) { runner.only('x', fn); }\nit('[sibling-rule] y', fn);",
    ];
    const actual = sources.map((source) =>
      mentionsOf(source)
        .filter((mention) => mention.id === 'sibling-rule')
        .map((mention) => mention.proves),
    );
    expect(actual).toStrictEqual([[false], [false], [true], [true]]);
  });
});

import { assert, describe, expect, it } from '@rstest/core';
import {
  lintRule,
  reportsOfRule,
} from '../../../../../tools/scripts/test/support/local-rule-lint.ts';
import type { Report } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const RULE_NAME = 'no-loop-only-expect';
const SPEC = 'packages/sample/test/sample.spec.ts';
const LOOP = 'for (const row of';
const COMPUTED_LOOP = 'for (const row of compatTable()) expect(row).toBe(1);';
const MESSAGE_TEXT = [
  'Every expect of this test is in a loop over a computed list. The test passes when the list is empty.',
  'Fix: check first that the list has rows.',
  '  expect(rows).not.toHaveLength(0);',
].join('\n');
const ROWS = "const ROWS = ['a', 'b'];";
const TABLE = 'const TABLE = { first: 1, second: 2 };';
const CASES = "const CASES = { valid: ['a', 'b'], other: ['c'] };";
const CASES_WITH_EMPTY = "const CASES = { valid: ['a', 'b'], none: [] };";
const OUTER_COMPUTED = 'const table = read();';
const OUTER_WRITTEN = 'const table = { first: 1 };';

const inTest = (...lines: readonly string[]): string =>
  ["it('case', () => {", ...lines, '});'].join('\n');

const loopOver = (list: string, ...setup: readonly string[]): string =>
  [...setup, inTest(`  for (const row of ${list}) expect(row).toBe(1);`)].join('\n');

const innerLoopOver = (list: string, outer: string, inner: string): string =>
  [outer, inTest(`  ${inner}`, `  for (const row of ${list}) expect(row).toBe(1);`)].join('\n');

const awaitedLoopOver = (list: string, ...setup: readonly string[]): string =>
  [
    ...setup,
    "it('case', async () => {",
    `  for (const row of await ${list}) expect(row).toBe(1);`,
    '});',
  ].join('\n');

function loopAt(code: string, needle: string): Report {
  const index = code.indexOf(needle);
  assert(index >= 0, `the source does not hold ${needle}`);
  const before = code.slice(0, index).split('\n');
  return ['loopOnly', before.length, (before.at(-1) ?? '').length + 1];
}

function expectReported(code: string, ...needles: readonly string[]): void {
  expect(reportsOfRule(RULE_NAME, code, SPEC), code).toStrictEqual(
    needles.map((needle) => loopAt(code, needle)),
  );
}

function expectEachReported(...sources: readonly string[]): void {
  for (const code of sources) expectReported(code, LOOP);
}

function expectSilent(...sources: readonly string[]): void {
  for (const code of sources) {
    expect(reportsOfRule(RULE_NAME, code, SPEC), code).toStrictEqual([]);
  }
}

describe('no-loop-only-expect: the loop and the checks', () => {
  it('[NLE-4606-1] [regression] a loop over the result of a call is reported, in place, through a const and as a stream', () => {
    expectEachReported(
      inTest('  for (const row of compatTable()) expect(row.emitter).toBe(EMITTERS[row.id]);'),
      inTest('  const rows = compatTable();', '  for (const row of rows) expect(row).toBe(1);'),
      loopOver('ROWS', 'const ROWS = compatTable();'),
    );
    expectReported(
      [
        "it('case', async () => {",
        '  for await (const row of stream()) expect(row).toBe(1);',
        '});',
      ].join('\n'),
      'for await',
    );
  });

  it('[NLE-4606-2] [regression] a written list that is filtered, cut or flattened is reported', () => {
    expectReported(
      [
        "const STATES = ['decide', 'plan', 'red'];",
        inTest(
          "  const orders = STATES.filter((state) => state !== 'decide');",
          '  for (const order of orders) expect(isKnown(order)).toBe(true);',
        ),
      ].join('\n'),
      'for (const order of orders)',
    );
    expectEachReported(
      loopOver("['a', 'b'].filter(isKnown)"),
      loopOver('ROWS.slice(2)', ROWS),
      loopOver('ROWS.flatMap(read)', ROWS),
    );
  });

  it('[NLE-4606-3] [regression] a loop over a written list is silent in each written form', () => {
    expectSilent(
      loopOver("['a', 'b']"),
      loopOver("['a', 'b'] as const"),
      inTest("  const rows = ['a', 'b'];", '  for (const row of rows) expect(row).toBe(1);'),
      loopOver('ROWS', ROWS),
      loopOver('ROWS', "const ROWS = ['a', 'b'] satisfies string[];"),
      loopOver('ROWS', "const ROWS = Object.freeze(['a', 'b']);"),
      loopOver("new Set(['a', 'b'])"),
      loopOver("new Map([['a', 1]])"),
      loopOver('ROWS', "const ROWS = Object.freeze(new Set(['a', 'b']));"),
      loopOver('Object.entries(TABLE)', TABLE),
      loopOver('Object.keys(TABLE)', TABLE),
      loopOver('Object.values(TABLE)', TABLE),
      loopOver('ROWS.map((name) => name.length)', ROWS),
      loopOver('ROWS.entries()', ROWS),
      loopOver('ROWS.keys()', ROWS),
      loopOver('ROWS.values()', ROWS),
      loopOver('ROWS.toSorted()', ROWS),
      loopOver('ROWS.toReversed()', ROWS),
      loopOver('[...ROWS]', ROWS),
      loopOver("'abc'"),
      loopOver('`abc`'),
      loopOver("isSlow ? ['a'] : ['b', 'c']"),
      innerLoopOver('Object.entries(table)', OUTER_COMPUTED, OUTER_WRITTEN),
      innerLoopOver('Object.keys(table)', OUTER_COMPUTED, OUTER_WRITTEN),
      innerLoopOver('Object.values(table)', OUTER_COMPUTED, OUTER_WRITTEN),
      innerLoopOver('table.map((name) => name.length)', OUTER_COMPUTED, "const table = ['a'];"),
    );
  });

  it('[NLE-4606-4] [regression] one check outside the loop makes the test silent', () => {
    expectSilent(
      inTest(
        '  const rows = compatTable();',
        '  expect(rows).not.toHaveLength(0);',
        '  for (const row of rows) expect(row.emitter).toBe(EMITTERS[row.id]);',
      ),
      inTest(`  ${COMPUTED_LOOP}`, '  expect(total()).toBe(3);'),
      inTest('  expect.assertions(3);', `  ${COMPUTED_LOOP}`),
      inTest('  expect.hasAssertions();', `  ${COMPUTED_LOOP}`),
      inTest('  expect.soft(total()).toBe(3);', `  ${COMPUTED_LOOP}`),
      inTest('  expect.poll(total).toBe(3);', `  ${COMPUTED_LOOP}`),
      inTest('  if (total() === 0) expect.unreachable();', `  ${COMPUTED_LOOP}`),
      inTest('  assert(total() > 0);', `  ${COMPUTED_LOOP}`),
      inTest('  assert.ok(total() > 0);', `  ${COMPUTED_LOOP}`),
      inTest('  expectRows(compatTable());', `  ${COMPUTED_LOOP}`),
      inTest('  for (const row of expectRows()) expect(row).toBe(1);'),
      inTest('  expectRows().forEach((row) => expect(row).toBe(1));'),
    );
  });

  it('[NLE-4606-5] [regression] a helper named expect and a capital is a check, and expectedRows and expect.any are none', () => {
    expectEachReported(
      inTest('  for (const row of compatTable()) expectRow(row);'),
      inTest('  for (const row of compatTable()) expect.soft(row).toBe(1);'),
      inTest('  for (const row of compatTable()) assert(row.isKnown);'),
      inTest('  for (const row of compatTable()) assert.equal(row.id, 1);'),
      inTest('  const rows = expectedRows();', '  for (const row of rows) expect(row).toBe(1);'),
      inTest(
        '  const shape = { id: expect.any(Number) };',
        '  for (const row of compatTable()) expect(row).toStrictEqual(shape);',
      ),
    );
    expectSilent(
      inTest('  for (const row of compatTable()) expectedRows(row);'),
      inTest('  for (const row of compatTable()) use(expect.any(row));'),
    );
  });

  it('[NLE-4606-6] [regression] the outer loop decides, and each test is judged alone and reported once', () => {
    expectReported(
      inTest(
        '  for (const row of compatTable()) {',
        "    for (const name of ['a', 'b']) expect(row[name]).toBe(1);",
        '  }',
      ),
      LOOP,
    );
    expectReported(
      inTest(
        '  for (const row of compatTable()) {',
        '    if (row.isKnown) expect(row.id).toBe(1);',
        '    expect(row.name).toBe(2);',
        '  }',
      ),
      LOOP,
    );
    expectReported(
      inTest(
        '  for (const first of compatTable()) expect(first).toBe(1);',
        '  for (const second of otherTable()) expect(second).toBe(2);',
      ),
      'for (const first of',
    );
    expectReported(
      [
        inTest('  for (const first of compatTable()) expect(first).toBe(1);'),
        inTest('  expect(total()).toBe(3);', `  ${COMPUTED_LOOP}`),
        inTest('  for (const third of otherTable()) expect(third).toBe(3);'),
      ].join('\n'),
      'for (const first of',
      'for (const third of',
    );
    expectSilent(
      inTest(
        "  for (const name of ['a', 'b']) {",
        '    for (const row of rowsOf(name)) expect(row).toBe(1);',
        '  }',
      ),
      inTest(`  ${COMPUTED_LOOP}`, "  for (const name of ['a', 'b']) expect(name).toBe(2);"),
    );
  });

  it('[NLE-4606-7] [regression] Object.entries of a computed value and forEach over a computed list are reported, forEach over a written list is silent', () => {
    expectEachReported(
      loopOver('Object.entries(compatTable())'),
      loopOver('Object.keys(compatTable())'),
      loopOver('Object.values(compatTable())'),
    );
    expectReported(
      inTest('  compatTable().forEach((row) => {', '    expect(row).toBe(1);', '  });'),
      'compatTable().forEach',
    );
    expectSilent(
      inTest("  ['a', 'b'].forEach((row) => {", '    expect(row).toBe(1);', '  });'),
      [ROWS, inTest('  ROWS.forEach((row) => expect(row).toBe(1));')].join('\n'),
    );
  });

  it('[NLE-4606-8] [regression] a written form that can have no rows is reported, and one written element is enough', () => {
    expectEachReported(
      loopOver('[]'),
      loopOver('[,]'),
      loopOver('ROWS', 'const ROWS = [];'),
      loopOver('Object.freeze([])'),
      loopOver('new Set()'),
      loopOver('new Set([])'),
      loopOver('new Map([])'),
      loopOver('new Set(...lists)'),
      loopOver("''"),
      loopOver('``'),
      loopOver('`${name}`'),
      loopOver('[...compatTable()]'),
      loopOver('Object.keys({})'),
      loopOver('Object.keys()'),
      loopOver("isSlow ? ['a'] : compatTable()"),
      loopOver("isSlow ? [] : ['a']"),
    );
    expectSilent(loopOver('[1, ...compatTable()]'), loopOver('[...compatTable(), 1]'));
  });
});

describe('no-loop-only-expect: names, members and wrappers', () => {
  it('[NLE-4606-9] [regression] an imported list is written when its name in the other module is in upper case', () => {
    expectSilent(
      loopOver('ROWS', "import { ROWS } from './rows.ts';"),
      loopOver('rows', "import { ALL_ROWS as rows } from './rows.ts';"),
      loopOver('ROWS.valid', "import { ROWS } from './rows.ts';"),
      innerLoopOver('rows', "import { rows } from './rows.ts';", "const rows = ['a'];"),
    );
    expectEachReported(
      innerLoopOver('rows', "import { ROWS as rows } from './rows.ts';", 'const rows = read();'),
      loopOver('rows', "import { rows } from './rows.ts';"),
      loopOver('ROWS', "import { rows as ROWS } from './rows.ts';"),
      loopOver('rows.valid', "import { rows } from './rows.ts';"),
    );
  });

  it('[NLE-4606-10] [regression] a const that names itself, a let and a parameter are computed', () => {
    expectEachReported(
      loopOver('rows', 'const rows = [...rows];'),
      loopOver('rows', 'const rows = others;', 'const others = rows;'),
      loopOver('rows', "let rows = ['a', 'b'];"),
      [
        "it.each([[['a', 'b']]])('case', (rows) => {",
        '  for (const row of rows) expect(row).toBe(1);',
        '});',
      ].join('\n'),
    );
  });

  it('[NLE-4606-11] [regression] the one message of the rule is the three-line text, character for character', () => {
    const found = lintRule(RULE_NAME, inTest(`  ${COMPUTED_LOOP}`), SPEC);
    expect(found.map(({ message }) => message)).toStrictEqual([MESSAGE_TEXT]);
  });

  it('[NLE-4606-12] [regression] a test and a check are found by the imported name, the module or the value of a const', () => {
    const outside = (check: string, ...setup: readonly string[]): string =>
      [...setup, inTest(`  ${check};`, `  ${COMPUTED_LOOP}`)].join('\n');
    const caseOf = (callee: string, ...setup: readonly string[]): string =>
      [...setup, `${callee}('case', () => {`, `  ${COMPUTED_LOOP}`, '});'].join('\n');
    expectEachReported(
      caseOf('test'),
      caseOf('it.only'),
      caseOf('it.skipIf(isSlow)'),
      caseOf('it', "import { expect, it } from './harness.ts';"),
      caseOf('check', "import { it as check } from '@rstest/core';"),
      caseOf('check', "import { test as check } from '@rstest/core';"),
      caseOf('check', 'const check = it.skipIf(isSlow);'),
      [
        "import { expect as verify } from '@rstest/core';",
        inTest('  for (const row of compatTable()) verify(row).toBe(1);'),
      ].join('\n'),
      outside('ok(total() > 0)', "import { ok } from './helpers.ts';"),
      outside('ok(total() > 0)'),
    );
    expectSilent(
      caseOf('it', "import { describe as it } from '@rstest/core';"),
      outside('verify(total()).toBe(3)', "import { expect as verify } from '@rstest/core';"),
      outside('ok(total() > 0)', "import { ok } from 'node:assert';"),
      outside('ok(total() > 0)', "import { ok } from 'node:assert/strict';"),
      outside('ok(total() > 0)', "import { ok } from 'assert';"),
      outside('ok(total() > 0)', "import { ok } from 'assert/strict';"),
      outside('isTrue(total() > 0)', "import { ok as isTrue } from 'node:assert';"),
      outside('strict.equal(total(), 3)', "import { strict } from 'node:assert';"),
      outside('check(total() > 0)', "import check from 'node:assert/strict';"),
      outside('check.equal(total(), 3)', "import check from 'node:assert/strict';"),
      outside('check.ok(total() > 0)', "import * as check from 'node:assert';"),
      outside('assert(total() > 0)', "import { assert } from '@rstest/core';"),
      outside('check(total() > 0)', "import { assert as check } from '@rstest/core';"),
    );
    const underParameter = (setup: string): string =>
      [
        setup,
        'const run = (check) => {',
        "  check('case', () => {",
        `    ${COMPUTED_LOOP}`,
        '  });',
        '};',
      ].join('\n');
    expectSilent(
      underParameter("import { it as check } from '@rstest/core';"),
      underParameter("import { test as check } from '@rstest/core';"),
    );
  });

  it('[NLE-4606-13] [regression] a local name that hides a known one is read as the local one', () => {
    expectEachReported(
      loopOver("Object.freeze(['a', 'b'])", 'const Object = makeObject();'),
      loopOver('Object.entries({ first: 1 })', 'const Object = makeObject();'),
      loopOver("new Set(['a', 'b'])", 'class Set {}'),
      loopOver("new Set(['a', 'b'])", 'var Set = makeSet();'),
      loopOver("new Map([['a', 1]])", 'class Map {}'),
      ['function assert(value) {}', inTest('  assert(total() > 0);', `  ${COMPUTED_LOOP}`)].join(
        '\n',
      ),
      innerLoopOver('Object.entries(table)', OUTER_WRITTEN, 'const table = {};'),
      innerLoopOver('Object.keys(table)', OUTER_WRITTEN, 'const table = {};'),
      innerLoopOver('Object.values(table)', OUTER_WRITTEN, 'const table = {};'),
      innerLoopOver('table.map((name) => name)', "const table = ['a'];", 'const table = [];'),
    );
    const hiddenCheck = (setup: string, name: string): string =>
      [setup, inTest(`  const ${name} = log;`, `  ${name}(1);`, `  ${COMPUTED_LOOP}`)].join('\n');
    expectEachReported(
      hiddenCheck("import { ok as verify } from 'node:assert';", 'verify'),
      hiddenCheck("import assert from 'node:assert';", 'assert'),
      hiddenCheck("import { expect as verify } from '@rstest/core';", 'verify'),
    );
    expectSilent(
      ['function it(name, run) {}', inTest(`  ${COMPUTED_LOOP}`)].join('\n'),
      ['const it = makeRunner();', inTest(`  ${COMPUTED_LOOP}`)].join('\n'),
      ['const run = (it) => {', inTest(`  ${COMPUTED_LOOP}`), '};'].join('\n'),
    );
  });

  it('[NLE-4606-14] [regression] parentheses, type wrappers, an optional chain and a key in quotes change no result', () => {
    expectEachReported(
      loopOver('(compatTable())'),
      loopOver('compatTable()!'),
      loopOver('(compatTable() as string[])'),
      loopOver('(compatTable() satisfies string[])'),
      loopOver('compatTable()?.rows'),
      ["(it)('case', () => {", `  ${COMPUTED_LOOP}`, '});'].join('\n'),
      ["it!('case', () => {", `  ${COMPUTED_LOOP}`, '});'].join('\n'),
      ["(it as Case)('case', () => {", `  ${COMPUTED_LOOP}`, '});'].join('\n'),
      ["it['only']('case', () => {", `  ${COMPUTED_LOOP}`, '});'].join('\n'),
      inTest('  for (const row of compatTable()) (expect)(row).toBe(1);'),
      inTest('  for (const row of compatTable()) expect!(row).toBe(1);'),
      inTest('  for (const row of compatTable()) expect?.(row).toBe(1);'),
    );
    expectReported(
      inTest('  compatTable()?.forEach((row) => expect(row).toBe(1));'),
      'compatTable()?.forEach',
    );
    expectReported(
      inTest("  compatTable()['forEach']((row) => expect(row).toBe(1));"),
      "compatTable()['forEach']",
    );
    expectSilent(
      loopOver("(['a', 'b'])"),
      loopOver("(['a', 'b'] as const)!"),
      loopOver("(['a', 'b'] satisfies string[])"),
      loopOver('ROWS?.values()', ROWS),
      loopOver("ROWS['values']()", ROWS),
      loopOver("Object['entries'](TABLE)", TABLE),
      inTest('  (expect)(total()).toBe(3);', `  ${COMPUTED_LOOP}`),
      inTest('  (expect as Check)(total()).toBe(3);', `  ${COMPUTED_LOOP}`),
      inTest('  expect?.(total()).toBe(3);', `  ${COMPUTED_LOOP}`),
      inTest("  expect['soft'](total()).toBe(3);", `  ${COMPUTED_LOOP}`),
      inTest('  assert?.ok(total() > 0);', `  ${COMPUTED_LOOP}`),
    );
  });

  it('[NLE-4606-15] [regression] the words in a string or in a comment count for nothing', () => {
    expectEachReported(
      inTest('  // expect(rows).not.toHaveLength(0);', `  ${COMPUTED_LOOP}`),
      inTest('  /* expect.hasAssertions(); */', `  ${COMPUTED_LOOP}`),
      inTest("  const text = 'expect(rows).not.toHaveLength(0)';", `  ${COMPUTED_LOOP}`),
    );
    expectReported(
      inTest('  for /* each */ (const row of /* the */ compatTable()) expect /* it */ (row);'),
      'for /* each */',
    );
    expectSilent(
      inTest(`  // ${COMPUTED_LOOP}`),
      inTest(`  log('${COMPUTED_LOOP}');`),
      `const text = \`${inTest(`  ${COMPUTED_LOOP}`)}\`;`,
    );
  });

  it('[NLE-4606-16] [regression] a member of a written object, or of each row of a written outer loop, is a written list when each list that the key can reach has rows', () => {
    expectSilent(
      loopOver('CASES.valid', CASES),
      loopOver("CASES['valid']", CASES),
      loopOver('CASES[key]', CASES),
      loopOver('CASES.valid', CASES_WITH_EMPTY),
      loopOver(
        'CASES[key]',
        "const CASES = Object.freeze({ valid: Object.freeze(['a']), other: Object.freeze(['b']) });",
      ),
      loopOver('valid', CASES, 'const { valid } = CASES;'),
      loopOver('list', CASES, 'const { valid: list } = CASES;'),
      loopOver('LISTS[0]', "const LISTS = [['a'], ['b', 'c']];"),
      loopOver('CASES.valid', "const BASE = { valid: ['a'] };", 'const CASES = { ...BASE };'),
      innerLoopOver('table.valid', OUTER_COMPUTED, "const table = { valid: ['a'] };"),
    );
    const outerValid = "const table = { valid: ['a'] };";
    expectEachReported(
      innerLoopOver('table.valid', outerValid, 'const table = { valid: [] };'),
      innerLoopOver('table.valid', outerValid, 'const table = { valid: read() };'),
      loopOver('CASES.none', CASES_WITH_EMPTY),
      loopOver("CASES['none']", CASES_WITH_EMPTY),
      loopOver('CASES[key]', CASES_WITH_EMPTY),
      loopOver('CASES[key]', "const CASES = { valid: ['a'], computed: compatTable() };"),
      loopOver('CASES.computed', "const CASES = { valid: ['a'], computed: compatTable() };"),
      loopOver('CASES.missing', CASES),
      loopOver('valid', CASES_WITH_EMPTY, 'const { none: valid } = CASES;'),
      loopOver('valid', 'const { valid } = compatTable();'),
      loopOver('LISTS[0]', "const LISTS = [['a'], []];"),
      loopOver('CASES.valid', "const CASES = { valid: ['a'], ...compatTable() };"),
      loopOver(
        'CASES.valid',
        "const BASE = { valid: ['a'] };",
        'const CASES = { ...BASE, valid: [] };',
      ),
      loopOver('CASES.valid', "const CASES = { get valid() { return ['a']; } };"),
      loopOver('CASES.values()', "const CASES = { values() { return []; }, other: ['a'] };"),
      loopOver('compatTable().rows'),
    );
    const casesOf = (pattern: string, list: string): string =>
      [
        `for (const ${pattern} of ${list}) {`,
        inTest('  for (const row of rows) expect(row).toBe(1);'),
        '}',
      ].join('\n');
    expectSilent(
      casesOf('rows', "[['a'], ['b', 'c']]"),
      casesOf('{ name, rows }', "[{ name: 'n', rows: ['a'] }, { name: 'm', rows: ['b'] }]"),
      casesOf('[name, rows]', "[['n', ['a']], ['m', ['b']]]"),
    );
    expectEachReported(
      casesOf('rows', "[['a'], []]"),
      casesOf('{ name, rows }', "[{ name: 'n', rows: ['a'] }, { name: 'm', rows: [] }]"),
      casesOf('[name, rows]', "[['n', ['a']], ['m', []]]"),
      casesOf('rows', 'compatTable()'),
      casesOf('{ name, rows }', 'compatTable()'),
      casesOf('[name, rows]', 'compatTable()'),
    );
  });

  it('[NLE-4606-17] [regression] a check outside a test, in another kind of loop or in a local helper is silent', () => {
    expectReported(inTest(`  ${COMPUTED_LOOP}`), LOOP);
    expectSilent(
      COMPUTED_LOOP,
      ['beforeEach(() => {', `  ${COMPUTED_LOOP}`, '});'].join('\n'),
      ["pattern.test('case', () => {", `  ${COMPUTED_LOOP}`, '});'].join('\n'),
      inTest('  while (rows.length > 0) expect(rows.pop()).toBe(1);'),
      inTest('  for (const key in compatTable()) expect(key).toBe(1);'),
      inTest('  for (let at = 0; at < total(); at += 1) expect(at).toBe(1);'),
      inTest('  compatTable().map((row) => expect(row).toBe(1));'),
      [
        'const checkRow = (row) => expect(row).toBe(1);',
        inTest('  for (const row of compatTable()) checkRow(row);'),
      ].join('\n'),
      inTest(
        '  const checkRow = (row) => expect(row).toBe(1);',
        '  for (const row of compatTable()) checkRow(row);',
      ),
    );
  });

  it('[NLE-4606-18] [regression] an awaited list is written when the list or the joined list is written', () => {
    expectSilent(
      awaitedLoopOver('Promise.all(ROWS.map(read))', ROWS),
      awaitedLoopOver("Promise.all([read('a'), read('b')])"),
      awaitedLoopOver('Promise.allSettled(ROWS.map(read))', ROWS),
      awaitedLoopOver('ROWS', ROWS),
    );
    expectEachReported(
      awaitedLoopOver('Promise.all(compatTable())'),
      awaitedLoopOver('Promise.allSettled(compatTable())'),
      awaitedLoopOver('Promise.all([])'),
      awaitedLoopOver("Promise.race(['a', 'b'])"),
      awaitedLoopOver('compatTable()'),
      awaitedLoopOver("Promise.all(['a', 'b'])", 'const Promise = makePromise();'),
    );
  });
});

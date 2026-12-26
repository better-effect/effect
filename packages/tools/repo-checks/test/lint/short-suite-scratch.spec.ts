import { describe, expect, it } from '@rstest/core';
import { lintRule } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const SPEC = 'ze-factory/domain/sample/test/sample.spec.ts';
const PHRASE = 'unit tests generated from this BDD description';
const PASTED = `'gate: ${PHRASE}: Given LG-02'`;
const SUITE = `describe(${PASTED}, () => {});`;
const CASE = "it('[LG-02] runs', () => {});";

const idsOf = (code: string): readonly (string | undefined)[] =>
  lintRule('short-suite-title', code, SPEC).map(({ messageId }) => messageId);

describe('scratch of the review of short-suite-title', () => {
  it('[SCR-01] an id that no case title surely holds stops the fix', () => {
    const titles = [
      "'runs ' + 'LG-02'.length",
      "'LG-02'.length + ' runs'",
      '`runs ${"LG-02".length}`',
      '`runs ${/* LG-02 */ size}`',
      '`runs ${/* LG-02 LG-02 */ size}`',
      '`[LG-02${suffix}]`',
      '`[LG-02-${suffix}]`',
      '`${prefix}LG-02 runs`',
    ];
    for (const title of titles) {
      const code = `${SUITE}\nit(${title}, () => {});`;
      expect(idsOf(code), code).toStrictEqual(['lostIds']);
    }
  });

  it('[SCR-02] a whole id before a run-time part, and a split literal id, count', () => {
    for (const title of ['`[LG-02] ${suffix}`', "'[LG-' + '02] runs'", "`[${'LG-02'}] runs`"]) {
      const code = `${SUITE}\nit(${title}, () => {});`;
      expect(idsOf(code), code).toStrictEqual(['pasted']);
    }
  });

  it('[SCR-03] a phrase that is not whole definite title text is silent', () => {
    const titles = [
      `'contests generated from this BDD description'`,
      `'${PHRASE}s'`,
      `\`gate \${/* ${PHRASE} */ size}\``,
      `'gate: ' + label('${PHRASE}')`,
    ];
    for (const title of titles) {
      const code = `describe(${title}, () => {});`;
      expect(idsOf(code), code).toStrictEqual([]);
    }
  });

  it('[SCR-04] a call that is not surely a suite is silent', () => {
    const heads = [
      'const run = false ? describe : it;\nrun',
      'const run = false ? describe : other;\nrun',
      'let run = describe;\nrun = it;\nrun',
      'describe.bind',
      'describe.call',
      'describe.apply',
      'it.bind',
      'it.call',
      'it.apply',
    ];
    for (const head of heads) {
      const code = `${head}(${PASTED}, () => {});\n${CASE}`;
      expect(idsOf(code), code).toStrictEqual([]);
    }
    const setup = `describe.each(${PASTED})('gate', () => {});`;
    expect(idsOf(setup), setup).toStrictEqual([]);
  });

  it('[SCR-05] a case alias that is not surely a case holds no id', () => {
    const heads = [
      'const run = false ? it : describe;\nrun',
      'let run = it;\nrun = other;\nrun',
      'it.bind',
    ];
    for (const head of heads) {
      const code = `${SUITE}\n${head}('[LG-02] runs', () => {});`;
      expect(idsOf(code), code).toStrictEqual(['lostIds']);
    }
  });

  it('[SCR-06] a suite reached through aliases, modifiers and factories is reported', () => {
    const heads = [
      "import * as rt from '@rstest/core';\nconst api = rt;\napi.describe",
      'const run = flag ? describe : describe.skip;\nrun',
      'describe?.only',
      'describe.each`a`',
      'describe.skipIf(true).each([1])',
      "describe['only']",
    ];
    for (const head of heads) {
      const code = `${head}(${PASTED}, () => {});\n${CASE}`;
      expect(idsOf(code), code).toStrictEqual(['pasted']);
    }
  });
});

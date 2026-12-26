import { describe, expect, it } from '@rstest/core';
import { lintRule } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';

const RULE = 'short-suite-title';
const SPEC = 'ze-factory/domain/sample/test/sample.spec.ts';
const PHRASE = 'unit tests generated from this BDD description';
const GUIDE = 'Guide: ai-sdlc/repository/knowledge/code.md';
const PASTED_TEXT = 'This describe title holds a pasted behaviour text';
const UNNAMED = `${PASTED_TEXT}. Write a short name of at most 120 characters in its place. ${GUIDE}`;
const CUT = "describe('load gate', () => {});";

const pasted = (name: string): string =>
  `${PASTED_TEXT}. Keep only the short name: ${name}. ${GUIDE}`;

const lostIds = (ids: string): string =>
  `${PASTED_TEXT} that names ${ids}, and no it title of this file does. Put each id in the title of its case, then keep only the short name. ${GUIDE}`;

const tooLong = (length: number, max: number): string =>
  `This describe title has ${String(length)} characters and the limit is ${String(max)}. Write a short name, and put each behaviour in an it title. ${GUIDE}`;

const suite = (title: string): string => `describe('${title}', () => {});`;

const messagesOf = (code: string): readonly string[] =>
  lintRule(RULE, code, SPEC).map(({ message }) => message);

function fixed(code: string): string {
  let text = code;
  for (const { fix } of lintRule(RULE, code, SPEC).toReversed()) {
    if (fix === undefined) continue;
    const [start, end] = fix.range;
    text = `${text.slice(0, start)}${fix.text}${text.slice(end)}`;
  }
  return text;
}

function expectCut(code: string, after: string, name = "'load gate'"): void {
  expect(messagesOf(code), code).toStrictEqual([pasted(name)]);
  expect(fixed(code), code).toBe(after);
  expect(messagesOf(after), after).toStrictEqual([]);
}

function expectKept(code: string, message: string): void {
  expect(messagesOf(code), code).toStrictEqual([message]);
  expect(fixed(code), code).toBe(code);
}

function expectSilent(code: string): void {
  expect(messagesOf(code), code).toStrictEqual([]);
}

describe('local/short-suite-title', () => {
  it('[SST-01] a pasted behaviour text is reported and cut to the short name, and a second run is silent', () => {
    expectCut(suite(`load gate: ${PHRASE}: Given the load average, When it is high`), CUT);
  });

  it('[SST-02] the small variants of the phrase are cut to the name', () => {
    expectCut(suite(`load gate: ${PHRASE}. Given the load average`), CUT);
    expectCut(
      suite(`[load-gate] ${PHRASE}: Given the load average`),
      suite('[load-gate]'),
      "'[load-gate]'",
    );
    expectCut(suite('load gate. These tests are generated from this BDD description.'), CUT);
  });

  it('[SST-03] a sum, a plain template and a name with a quote are cut', () => {
    expectCut(
      `describe(\n  'load gate: ' +\n    '${PHRASE}: ' +\n    'Given the load average',\n  () => {},\n);`,
      "describe(\n  'load gate',\n  () => {},\n);",
    );
    expectCut(`describe(\`load gate: ${PHRASE}: Given\`, () => {});`, CUT);
    expectCut(
      `describe("the gate's load: ${PHRASE}: Given", () => {});`,
      `describe("the gate's load", () => {});`,
      `"the gate's load"`,
    );
  });

  it('[SST-04] a title of 121 characters is too long and a title of 120 is not', () => {
    expectKept(suite('a'.repeat(121)), tooLong(121, 120));
    expectSilent(suite('a'.repeat(120)));
  });

  it('[SST-05] a short title, a title that is not at the call and a phrase in a comment are silent', () => {
    expectSilent(CUT);
    expectSilent('describe(`rule ${name}`, () => {});');
    expectSilent('describe(title, () => {});');
    expectSilent('describe();');
    expectSilent('describe(...titles);');
    expectSilent(`// ${PHRASE}\ndescribe('', () => {});`);
  });

  it('[SST-06] a title with no usable name is reported and stays, and a name of 120 characters is usable', () => {
    const longest = 'a'.repeat(120);
    expectKept(suite(`${PHRASE}: Given the load average`), UNNAMED);
    expectKept(suite(`${'a'.repeat(121)}: ${PHRASE}: Given`), UNNAMED);
    expectKept(`describe(\`rule \${name}: ${PHRASE}: Given\`, () => {});`, UNNAMED);
    expectCut(suite(`${longest}: ${PHRASE}: Given`), suite(longest), `'${longest}'`);
  });

  it('[SST-07] an id that no it title holds is named and stops the fix', () => {
    const two = suite(`load gate: ${PHRASE}: Given a load (QXA-01, QXA-02)`);
    const first = "it('[QXA-01] waits', () => {});";
    const both = `${first}\nit('[QXA-02] starts', () => {});`;
    expectKept(`${two}\n${first}`, lostIds('QXA-02'));
    expectCut(`${two}\n${both}`, `${CUT}\n${both}`);
  });

  it('[SST-08] an it title is silent', () => {
    expectSilent(`it('${PHRASE}: ${'a'.repeat(121)}', () => {});`);
  });

  it('[SST-09] the only, skip and each forms of describe are cut', () => {
    for (const callee of ['describe.only', 'describe.skip', "describe.each(['a'])"]) {
      expectCut(
        `${callee}('load gate: ${PHRASE}: Given', () => {});`,
        `${callee}('load gate', () => {});`,
      );
    }
  });

  it('[SST-10] the option max sets the limit', () => {
    const option = '/* eslint local/short-suite-title: ["error", { "max": 10 }] */';
    expectKept(`${option}\n${suite('a'.repeat(11))}`, tooLong(11, 10));
    expectSilent(`${option}\n${suite('a'.repeat(10))}`);
  });

  it('[SST-11] an id in the it title of the file before does not count', () => {
    expectSilent("it('[QXA-03] waits', () => {});");
    expectKept(suite(`load gate: ${PHRASE}: Given a load (QXA-03)`), lostIds('QXA-03'));
    expectSilent('');
  });

  it('[SST-12] a renamed, a namespace and an aliased describe are cut', () => {
    const after = "('load gate', () => {});";
    const heads: readonly (readonly [id: string, head: string])[] = [
      [
        'QXA-04',
        "import { describe as group } from '@rstest/core';\nit('[QXA-04] waits', () => {});\ngroup",
      ],
      [
        'QXA-05',
        "import * as rstest from '@rstest/core';\nrstest.it('[QXA-05] waits', () => {});\nrstest.describe.only",
      ],
      ['QXA-06', "const group = describe.skipIf(true);\nit('[QXA-06] waits', () => {});\ngroup"],
      ['QXA-07', "const modeIt = it.skipIf(true);\nmodeIt('[QXA-07] waits', () => {});\ndescribe"],
    ];
    for (const [id, head] of heads) {
      const before = `('load gate: ${PHRASE}: Given a load (${id})', () => {});`;
      expectCut(`${head}${before}`, `${head}${after}`);
    }
  });

  it('[SST-13] a describe of another module or of the file itself is silent', () => {
    const call = suite(`load gate: ${PHRASE}: Given`);
    const heads = [
      "import { describe } from './sample.ts';",
      'function describe() {}',
      'enum describe { one }',
      'namespace describe { export const one = 1; }',
      'var describe = other;',
    ];
    for (const head of heads) expectSilent(`${head}\n${call}`);
    expectSilent(`function run(describe) { ${call} }`);
  });

  it('[SST-14] a comment inside the title stops the fix', () => {
    expectKept(`describe('load gate: ' + /* why */ '${PHRASE}: Given', () => {});`, UNNAMED);
  });

  it('[SST-15] parentheses and a type assertion around the title stay', () => {
    expectCut(
      `describe(('load gate: ${PHRASE}: Given'), () => {});`,
      "describe(('load gate'), () => {});",
    );
    expectCut(
      `describe('load gate: ${PHRASE}: Given' as string, () => {});`,
      "describe('load gate' as string, () => {});",
    );
  });

  it('[SST-16] a pasted title inside a pasted suite is cut too', () => {
    const code = `describe('load gate: ${PHRASE}: Given', () => {\n  describe('slots: ${PHRASE}: Given', () => {});\n});`;
    const after = "describe('load gate', () => {\n  describe('slots', () => {});\n});";
    expect(messagesOf(code)).toStrictEqual([pasted("'load gate'"), pasted("'slots'")]);
    expect(fixed(code)).toBe(after);
    expectSilent(after);
  });

  it('[SST-17] an id with a lower-case part or a capital at its end counts as an id', () => {
    const range = suite(`load gate: ${PHRASE}: each case passes (HC-claude-01..28)`);
    const built = 'for (const each of cases) it(`[${each.id}] ${each.title}`, () => {});';
    const other = "it('[HC-codex-01] starts', () => {});";
    const capital = suite(`load gate: ${PHRASE}: Given a gate (QXB-18B)`);
    const parent = "it('[QXB-18] runs', () => {});";
    const held = "it('[QXB-18B] runs', () => {});";
    expectKept(`${range}\n${built}`, lostIds('HC-claude-01'));
    expectKept(`${range}\n${other}`, lostIds('HC-claude-01'));
    expectKept(`${capital}\n${parent}`, lostIds('QXB-18B'));
    expectCut(`${capital}\n${held}`, `${CUT}\n${held}`);
  });
});

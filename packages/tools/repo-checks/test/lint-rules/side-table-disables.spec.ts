import { ok } from 'node:assert/strict';
import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from '@rstest/core';

type Reported = readonly [string, number, number];

interface Row {
  readonly title: string;
  readonly code: string;
  readonly reported: readonly Reported[];
}

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const SOURCE_FILE = path.join(ROOT, 'packages/schema/src/encode.ts');
const TEST_FILE = path.join(ROOT, 'packages/schema/test/encode.spec.ts');
const LINT_TIMEOUT_MS = 240_000;
const GUARDED_RULE = '@better-effect/no-weakmap-side-table';
const FINDING_ID = 'local/undecided-side-table-disable';
const SIDE_TABLE = 'sideTable';
const COVERED = 'disableWithoutDecision';
const FATAL = 'fatal';
const TABLE = 'export const tables: WeakMap<object, number> = new WeakMap();';
const TABLE_COLUMN = 48;
const COMMENT_AFTER_TABLE = TABLE.length + 2;
const DECIDED = '-- DL-226';
const TYPE_ONLY_IMPORT =
  "import { Op } from '@better-effect/core';\nexport type Alias = Op<number>;\n";

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;
const withTable = (...rows: readonly string[]): string => lines(...rows, TABLE);
const undecided = (line: number, column = 1): Reported => [FINDING_ID, line, column];
const own = (line: number, column = TABLE_COLUMN): Reported => [SIDE_TABLE, line, column];

function newEslint(fix: boolean): ESLint {
  return new ESLint({
    cwd: ROOT,
    fix,
    overrideConfig: fix
      ? []
      : [{ files: ['packages/*/src/**/*.ts'], rules: { [GUARDED_RULE]: 'error' } }],
  });
}

async function resultOf(code: string, file: string, fix = false): Promise<ESLint.LintResult> {
  const [result] = await newEslint(fix).lintText(code, { filePath: file });
  ok(result !== undefined);
  return result;
}

async function reportedFor(code: string, file = SOURCE_FILE): Promise<readonly Reported[]> {
  const { messages } = await resultOf(code, file);
  return messages
    .filter(
      ({ ruleId, fatal, message }) =>
        (fatal === true || ruleId === GUARDED_RULE || ruleId === FINDING_ID) &&
        !message.startsWith('Definition for rule'),
    )
    .map(({ ruleId, messageId, fatal, line, column }): Reported => {
      const name = fatal === true ? FATAL : (messageId ?? ruleId ?? FATAL);
      return [name, line, column];
    });
}

async function expectRows(rows: readonly Row[]): Promise<void> {
  for (const row of rows)
    expect(await reportedFor(row.code), row.title).toStrictEqual(row.reported);
}

const REPORTED_DIRECTIVES: readonly Row[] = [
  {
    title: 'a block disable that names the rule',
    code: withTable(`/* eslint-disable ${GUARDED_RULE} */`),
    reported: [undecided(1)],
  },
  {
    title: 'a block disable with a reason that holds no decision id',
    code: withTable(`/* eslint-disable ${GUARDED_RULE} -- shared cache */`),
    reported: [undecided(1)],
  },
  {
    title: 'a block disable that names the rule and the finding id together',
    code: withTable(`/* eslint-disable ${GUARDED_RULE}, ${FINDING_ID} */`),
    reported: [undecided(1)],
  },
  {
    title: 'a block disable that names no rule',
    code: withTable('/* eslint-disable */'),
    reported: [undecided(1)],
  },
  {
    title: 'a disable-line comment after the table',
    code: lines(`${TABLE} // eslint-disable-line ${GUARDED_RULE}`),
    reported: [undecided(1, COMMENT_AFTER_TABLE)],
  },
  {
    title: 'a disable-line comment that names the rule and the finding id together',
    code: lines(`${TABLE} // eslint-disable-line ${GUARDED_RULE}, ${FINDING_ID}`),
    reported: [undecided(1, COMMENT_AFTER_TABLE)],
  },
  {
    title: 'a disable-line comment that names no rule',
    code: lines(`${TABLE} // eslint-disable-line`),
    reported: [undecided(1, COMMENT_AFTER_TABLE)],
  },
  {
    title: 'a disable-next-line comment that names no rule',
    code: withTable('// eslint-disable-next-line'),
    reported: [undecided(1)],
  },
  {
    title: 'a block disable with the rule name in single quotes',
    code: withTable(`/* eslint-disable '${GUARDED_RULE}' */`),
    reported: [undecided(1)],
  },
  {
    title: 'a block disable with the rule name in double quotes',
    code: withTable(`/* eslint-disable "${GUARDED_RULE}" */`),
    reported: [undecided(1)],
  },
  {
    title: 'a disable-line comment with the rule name in double quotes',
    code: lines(`${TABLE} // eslint-disable-line "${GUARDED_RULE}"`),
    reported: [undecided(1, COMMENT_AFTER_TABLE)],
  },
  {
    title: 'a disable-next-line comment with the rule name in double quotes',
    code: withTable(`// eslint-disable-next-line "${GUARDED_RULE}"`),
    reported: [undecided(1)],
  },
];

const DECIDED_DIRECTIVES: readonly Row[] = [
  {
    title: 'a block disable with a decision id',
    code: withTable(`/* eslint-disable ${GUARDED_RULE} ${DECIDED} */`),
    reported: [],
  },
  {
    title: 'a block disable with the decision id on a following line',
    code: withTable(`/* eslint-disable ${GUARDED_RULE}`, `   ${DECIDED} */`),
    reported: [],
  },
  {
    title: 'a disable-line comment with a decision id',
    code: lines(`${TABLE} // eslint-disable-line ${GUARDED_RULE} ${DECIDED}`),
    reported: [],
  },
  {
    title: 'a disable-next-line comment with a decision id',
    code: withTable(`// eslint-disable-next-line ${GUARDED_RULE} ${DECIDED}`),
    reported: [],
  },
  {
    title: 'a block disable that names no rule, with a decision id',
    code: withTable(`/* eslint-disable ${DECIDED} */`),
    reported: [],
  },
  {
    title: 'a block disable with the rule name in quotes and a decision id',
    code: withTable(`/* eslint-disable "${GUARDED_RULE}" ${DECIDED} */`),
    reported: [],
  },
];

const IGNORED_DIRECTIVES: readonly Row[] = [
  [
    'a disable of another rule',
    `/* eslint-disable ${GUARDED_RULE.replace('side-table', 'other')} */`,
  ],
  [
    'a disable under another plugin namespace',
    '/* eslint-disable example/no-weakmap-side-table */',
  ],
  ['a disable that uses the bare rule name', '/* eslint-disable no-weakmap-side-table */'],
  ['a disable with mismatched quotes', `/* eslint-disable '${GUARDED_RULE}" */`],
  ['a disable with two names and no comma', `/* eslint-disable ${GUARDED_RULE} local/other */`],
  ['a decision id glued on without spaces', `/* eslint-disable ${GUARDED_RULE}--DL-226 */`],
  ['an enable comment', `/* eslint-enable ${GUARDED_RULE} */`],
  ['a comment that only names the rule', `// ${GUARDED_RULE}`],
  ['directive text inside a string', `export const text = '/* eslint-disable ${GUARDED_RULE} */';`],
  ['a plain disable in a line comment', `// eslint-disable ${GUARDED_RULE}`],
  ['an oxlint block directive', `/* oxlint-disable ${GUARDED_RULE} */`],
].map(([title = '', directive = '']): Row => ({
  title,
  code: withTable(directive),
  reported: [own(2)],
}));

describe('side-table-disables', () => {
  it(
    '[UD-01][regression] a directive that switches the rule off with no decision id is reported once, on the comment',
    async () => {
      await expectRows(REPORTED_DIRECTIVES);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-02][regression] a directive with a decision id is not reported',
    async () => {
      await expectRows(DECIDED_DIRECTIVES);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-03][regression] a comment that does not switch the rule off is not judged, and the table is still reported',
    async () => {
      await expectRows(IGNORED_DIRECTIVES);
      const multiline = lines(`/* eslint-disable-line`, `   ${GUARDED_RULE} */`, TABLE);
      expect(await reportedFor(multiline)).toStrictEqual([own(3)]);
      const diagnostic = (await resultOf(multiline, SOURCE_FILE)).messages.find(
        ({ ruleId, line }) => ruleId === null && line === 1,
      );
      expect(diagnostic?.column).toBe(1);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-04][regression] a next-line directive without an id gets only the report of the rule',
    async () => {
      const code = withTable(`// eslint-disable-next-line ${GUARDED_RULE}`);
      expect(await reportedFor(code)).toStrictEqual([[COVERED, 1, 1]]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-05][regression] a next-line directive whose own report an earlier directive hides is reported',
    async () => {
      const code = lines(
        `// eslint-disable-next-line ${GUARDED_RULE} ${DECIDED}`,
        `// eslint-disable-next-line ${GUARDED_RULE}`,
        TABLE,
      );
      expect(await reportedFor(code)).toStrictEqual([undecided(2)]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-06][regression] a package test file is not judged',
    async () => {
      expect(
        await reportedFor(withTable(`/* eslint-disable ${GUARDED_RULE} */`), TEST_FILE),
      ).toStrictEqual([]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-07][regression] a source that does not parse gets only the parse error',
    async () => {
      const reported = await reportedFor(
        lines(`/* eslint-disable ${GUARDED_RULE} */`, 'const = ;'),
      );
      expect(reported.map(([name]) => name)).toStrictEqual([FATAL]);
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-08][regression] a fixable finding of another rule is still fixed',
    async () => {
      const result = await resultOf(TYPE_ONLY_IMPORT, SOURCE_FILE, true);
      expect(result.output).toContain("import type { Op } from '@better-effect/core';");
    },
    LINT_TIMEOUT_MS,
  );

  it(
    '[UD-09][regression] two undecided comments that open on one line are each reported at their own column',
    async () => {
      const first = `/* eslint-disable-next-line ${GUARDED_RULE} */`;
      const code = lines(`${first} /* eslint-disable-next-line "${GUARDED_RULE}"`, ' */', TABLE);
      expect(await reportedFor(code)).toStrictEqual([
        [COVERED, 1, 1],
        undecided(1, first.length + 2),
      ]);
    },
    LINT_TIMEOUT_MS,
  );
});

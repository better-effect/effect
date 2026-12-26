import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../../..');

const PAGE = 'docs/migration/editor-tooling-completions.md';

const LINT_SPEC = 'packages/lint/test/rules/editor-tooling-completions.spec.ts';

const RULE_ID = /^[a-z]+(?:-[a-z]+)+$/u;

const CELL_BREAK = /(?<!\\)\|/u;

const COVERED = 'covered by';
const PLATFORM = 'platform/TS covers it';
const NOT_NEEDED = 'not needed';

interface Expected {
  readonly item: string;
  readonly disposition: string;
}

interface Row {
  readonly item: string;
  readonly disposition: string;
  readonly reason: string;
  readonly followUp: string;
}

const expected = (disposition: string, ...items: readonly string[]): readonly Expected[] =>
  items.map((item) => ({ item, disposition }));

const UPSTREAM_ITEMS: readonly Expected[] = Object.freeze([
  ...expected(
    NOT_NEEDED,
    'contextSelfInClasses',
    'effectDataClasses',
    'effectSchemaSelfInClasses',
    'effectSelfInClasses',
    'serviceMapSelfInClasses',
    'genFunctionStar',
    'effectCodegensComment',
  ),
  ...expected(COVERED, 'effectDiagnosticsComment'),
  ...expected(NOT_NEEDED, 'rpcMakeClasses', 'schemaBrand'),
  ...expected(COVERED, 'span name from export name (LS)'),
  ...expected(NOT_NEEDED, 'duration string completion (LS)', 'namespace import style setting (LS)'),
  ...expected(PLATFORM, 'quick info: extended effect type (LS)'),
  ...expected(
    NOT_NEEDED,
    'quick info: types at a delegation point (LS)',
    'quick info: how a layer got each service (LS)',
    'quick info: layer graph (LS)',
    'misc: go to definition for RPC clients (LS)',
  ),
]);

function read(relative: string): string {
  return readFileSync(path.join(ROOT, relative), 'utf8');
}

function unquote(cell: string): string {
  return cell.length > 2 && cell.startsWith('`') && cell.endsWith('`') ? cell.slice(1, -1) : cell;
}

function rowsOf(markdown: string): readonly Row[] {
  return markdown
    .split('\n')
    .filter(
      (line) => line.startsWith('| ') && !line.startsWith('| Upstream') && !line.includes('---'),
    )
    .map((line) => line.split(CELL_BREAK).map((cell) => cell.trim()))
    .map(([, item = '', disposition = '', reason = '', followUp = '']) => ({
      item,
      disposition,
      reason,
      followUp,
    }));
}

function problemsOf(items: readonly Expected[], rows: readonly Row[]): readonly string[] {
  const names = items.map((entry) => entry.item);
  const missing = names.filter(
    (name) => rows.filter((row) => unquote(row.item) === name).length !== 1,
  );
  const unknown = rows.filter((row) => !names.includes(unquote(row.item)));
  const wrongKind = rows.flatMap((row) => {
    const want = items.find((entry) => entry.item === unquote(row.item));
    return want === undefined || want.disposition === row.disposition ? [] : [{ row, want }];
  });
  const noReason = rows.filter((row) => row.reason === '');
  const noIssue = rows.filter(
    (row) => row.disposition === 'open' && !/^#[1-9]\d*$/u.test(row.followUp),
  );
  return [
    ...missing.map((name) => `${name}: not exactly once`),
    ...unknown.map((row) => `${unquote(row.item)}: not an upstream item`),
    ...wrongKind.map(
      ({ row, want }) =>
        `${unquote(row.item)}: disposition ${row.disposition}, expected ${want.disposition}`,
    ),
    ...noReason.map((row) => `${unquote(row.item)}: no reason`),
    ...noIssue.map((row) => `${unquote(row.item)}: open without an issue`),
  ];
}

function coveredProblems(
  rows: readonly Row[],
  hasRule: (id: string) => boolean,
  lintSpec: string,
): readonly string[] {
  return rows
    .filter((row) => row.disposition === COVERED)
    .flatMap((row) => {
      const item = unquote(row.item);
      const ids = [...row.reason.matchAll(/`([^`]+)`/gu)]
        .map(([, id = '']) => id)
        .filter((id) => RULE_ID.test(id));
      const ruleProblems =
        ids.length === 0
          ? [`${item}: names no rule`]
          : ids.filter((id) => !hasRule(id)).map((id) => `${item}: ${id} has no rule file`);
      const caseProblems = lintSpec.includes(`] ${item}:`) ? [] : [`${item}: no case in the spec`];
      return [...ruleProblems, ...caseProblems];
    });
}

const GOOD_ROWS: readonly Row[] = UPSTREAM_ITEMS.map(({ item, disposition }) => ({
  item: `\`${item}\``,
  disposition,
  reason: 'a reason',
  followUp: '',
}));

const ruleFileExists = (id: string): boolean =>
  existsSync(path.join(ROOT, 'packages/lint/src/rules', `${id}.ts`));

describe('[editor-tooling-completions] the mapping of the completions and quick info of the Effect editor tooling', () => {
  it('[ETCI-03] the page maps each of the 18 upstream items once, with the settled disposition and a reason', () => {
    expect(UPSTREAM_ITEMS).toHaveLength(18);
    expect(problemsOf(UPSTREAM_ITEMS, rowsOf(read(PAGE)))).toEqual([]);
  });

  it('[ETCI-04] [regression] a table with a missing, doubled, unknown, unsettled or reasonless row is reported', () => {
    const target = 'effectDataClasses';
    const changed = (change: Partial<Row>): readonly Row[] =>
      GOOD_ROWS.map((row) => (unquote(row.item) === target ? { ...row, ...change } : row));
    const without = GOOD_ROWS.filter((row) => unquote(row.item) !== target);
    const twice = [...GOOD_ROWS, ...GOOD_ROWS.filter((row) => unquote(row.item) === target)];
    const extra = [
      ...GOOD_ROWS,
      { item: '`something else`', disposition: NOT_NEEDED, reason: 'a reason', followUp: '' },
    ];
    expect(problemsOf(UPSTREAM_ITEMS, GOOD_ROWS)).toEqual([]);
    expect(problemsOf(UPSTREAM_ITEMS, without)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(UPSTREAM_ITEMS, twice)).toEqual([`${target}: not exactly once`]);
    expect(problemsOf(UPSTREAM_ITEMS, extra)).toEqual(['something else: not an upstream item']);
    expect(problemsOf(UPSTREAM_ITEMS, changed({ disposition: PLATFORM }))).toEqual([
      `${target}: disposition ${PLATFORM}, expected ${NOT_NEEDED}`,
    ]);
    expect(problemsOf(UPSTREAM_ITEMS, changed({ reason: '' }))).toEqual([`${target}: no reason`]);
    expect(problemsOf(UPSTREAM_ITEMS, changed({ disposition: 'open' }))).toEqual([
      `${target}: disposition open, expected ${NOT_NEEDED}`,
      `${target}: open without an issue`,
    ]);
    expect(problemsOf(UPSTREAM_ITEMS, changed({ disposition: 'open', followUp: '#12' }))).toEqual([
      `${target}: disposition open, expected ${NOT_NEEDED}`,
    ]);
    expect(problemsOf(UPSTREAM_ITEMS, [])).toEqual(
      UPSTREAM_ITEMS.map(({ item }) => `${item}: not exactly once`),
    );
    const covered = (reason: string): Row => ({
      item: '`effectDiagnosticsComment`',
      disposition: COVERED,
      reason,
      followUp: '',
    });
    const hasRule = (id: string): boolean => id === 'no-comments';
    const lintSpec = '[ETCI-02] effectDiagnosticsComment: a case';
    expect(
      coveredProblems([covered('`no-comments` (`directiveReason`)')], hasRule, lintSpec),
    ).toEqual([]);
    expect(coveredProblems([covered('`directiveReason`')], hasRule, lintSpec)).toEqual([
      'effectDiagnosticsComment: names no rule',
    ]);
    expect(coveredProblems([covered('`no-such-rule`')], hasRule, lintSpec)).toEqual([
      'effectDiagnosticsComment: no-such-rule has no rule file',
    ]);
    expect(coveredProblems([covered('`no-comments`')], hasRule, '')).toEqual([
      'effectDiagnosticsComment: no case in the spec',
    ]);
  });

  it('[ETCI-05] every covered row names a rule file and has its case in the lint spec', () => {
    const covered = rowsOf(read(PAGE)).filter((row) => row.disposition === COVERED);
    expect(covered).toHaveLength(2);
    expect(coveredProblems(covered, ruleFileExists, read(LINT_SPEC))).toEqual([]);
  });
});

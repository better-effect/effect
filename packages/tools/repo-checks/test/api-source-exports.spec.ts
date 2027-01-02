import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { SCAN_ROOT, parsed } from './support/source-scan.ts';

const SPEC_TEXT = readFileSync(path.join(SCAN_ROOT, 'docs/specs/api-spec-all.md'), 'utf8');
const PARSE_ERROR_CLASS = `export declare class ParseError extends Error implements NamedError<"ParseError"> {
  constructor(fields: { readonly issues: readonly Issue[]; readonly message: string });
  readonly name: "ParseError";
  readonly issues: readonly Issue[];
  readonly message: string;
  toJSON(): { readonly name: "ParseError"; readonly [field: string]: unknown };
}`;
const ABORT_TABLE_HEAD = `
### Abort reasons set by core

| Reason given to the aborted work | Set by |
|---|---|
`;
const RESULT_DROPPED = /(?:asResult|settle)`? (?:is|was) dropped/u;
const TRANSIENT_DROPPED =
  /`isTransient`(?: and its parameter type `MaybeTagged`)? (?:(?:was|were) )?(?:dropped|no longer exists)/u;
const CORE_SOURCE = 'docs/specs/api-sources/core.d.ts';
const AIRLOCK_ENDING = /\bQ-API-core-13\b/u;
const AIRLOCK_ROW = '| Q-API-core-13 ';

function declaredNames(statement: ts.Statement): readonly string[] {
  if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
    return statement.name === undefined ? [] : [statement.name.text];
  }
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap(({ name }) =>
    ts.isIdentifier(name) ? [name.text] : [],
  );
}

function abortReasonRows(setBy: string): readonly string[] {
  const [, after = ''] = SPEC_TEXT.split(ABORT_TABLE_HEAD);
  const [body = ''] = after.split(/\n(?!\|)/u);
  return body.split('\n').filter((line) => line.startsWith('|') && line.includes(setBy));
}

function declaredClass(file: string, name: string): string {
  const source = parsed(`docs/specs/api-sources/${file}`);
  const found = source.statements.find(
    (statement) => ts.isClassDeclaration(statement) && statement.name?.text === name,
  );
  return found === undefined ? '' : found.getText(source);
}

function locallyExported(file: string): readonly string[] {
  return parsed(`docs/specs/api-sources/${file}`).statements.flatMap((statement) => {
    if (ts.isExportAssignment(statement)) {
      return ts.isIdentifier(statement.expression) ? [statement.expression.text] : [];
    }
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier !== undefined) return [];
    const { exportClause } = statement;
    if (exportClause === undefined || !ts.isNamedExports(exportClause)) return [];
    return exportClause.elements.map(({ name, propertyName }) => (propertyName ?? name).text);
  });
}

function documented(file: string, name: string): string {
  const source = parsed(`docs/specs/api-sources/${file}`);
  const found = source.statements.find((statement) => declaredNames(statement).includes(name));
  return found === undefined ? '' : source.text.slice(found.getStart(source, true), found.end);
}

function staleLines(dropped: RegExp, decision: string): readonly string[] {
  return SPEC_TEXT.split('\n').filter((line) => dropped.test(line) && !line.includes(decision));
}

function airlockReturns(): readonly string[] {
  const source = parsed(CORE_SOURCE);
  return source.statements.flatMap((statement) =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === 'airlock'
      ? [statement.type?.getText(source) ?? '']
      : [],
  );
}

function optionDoc(file: string, typeName: string, option: string): string {
  const source = parsed(`docs/specs/api-sources/${file}`);
  const found = source.statements
    .filter(ts.isTypeAliasDeclaration)
    .filter(({ name }) => name.text === typeName)
    .flatMap(({ type }) => (ts.isIntersectionTypeNode(type) ? type.types : [type]))
    .filter(ts.isTypeLiteralNode)
    .flatMap(({ members }) => members)
    .find(
      (member) =>
        ts.isPropertySignature(member) &&
        ts.isIdentifier(member.name) &&
        member.name.text === option,
    );
  return found === undefined
    ? ''
    : source.text.slice(found.getStart(source, true), found.getStart(source));
}

function partOf(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  if (from === -1) return '';
  const rest = text.slice(from + start.length);
  const to = rest.indexOf(end);
  return to === -1 ? rest : rest.slice(0, to);
}

function tableRows(text: string, header: string): string {
  const lines = text.split('\n');
  const at = lines.findIndex(
    (line, index) => line.startsWith(header) && /^\|[-:| ]+\|$/u.test(lines[index + 1] ?? ''),
  );
  if (at === -1) return '';
  const below = lines.slice(at + 2);
  const end = below.findIndex((line) => !line.startsWith('|'));
  const rows = end === -1 ? below : below.slice(0, end);
  return rows.map((row) => `\n${row}`).join('');
}

describe('the API specs list the shipped exports of the decision', () => {
  it('[ASE-01] cache declares DEFAULT_MEMO_CAPACITY with a doc line @DL-233', () => {
    const text = documented('cache.d.ts', 'DEFAULT_MEMO_CAPACITY');
    expect(text.startsWith('/**')).toBe(true);
    expect(text).toContain('export declare const DEFAULT_MEMO_CAPACITY: 1000;');
    expect(SPEC_TEXT).toContain(text);
  });

  it('[ASE-02] cache declares DEFAULT_MEMO_IN_FLIGHT with a doc line @DL-233', () => {
    const text = documented('cache.d.ts', 'DEFAULT_MEMO_IN_FLIGHT');
    expect(text.startsWith('/**')).toBe(true);
    expect(text).toContain('export declare const DEFAULT_MEMO_IN_FLIGHT: "share";');
    expect(SPEC_TEXT).toContain(text);
  });

  it('[ASE-03] core declares asResult with a doc line @DL-153', () => {
    const text = documented('core.d.ts', 'asResult');
    expect(text.startsWith('/**')).toBe(true);
    expect(text).toContain('(op: Op<A, E, R>): Op<Result<A, E>, never, R>;');
    expect(SPEC_TEXT).toContain(text);
  });

  it('[ASE-04] core declares isTransient with a doc line @DL-169', () => {
    const text = documented('core.d.ts', 'isTransient');
    expect(text.startsWith('/**')).toBe(true);
    expect(text).toContain('export declare const isTransient: (failure: unknown) => boolean;');
    expect(SPEC_TEXT).toContain(text);
  });

  it('[ASE-05] test declares DEFAULT_FAKE_CLOCK_START with a doc line @DL-233', () => {
    const text = documented('test.d.ts', 'DEFAULT_FAKE_CLOCK_START');
    expect(text.startsWith('/**')).toBe(true);
    expect(text).toContain('export declare const DEFAULT_FAKE_CLOCK_START: 0;');
    expect(SPEC_TEXT).toContain(text);
  });

  it('[ASE-589-1] schema declares ParseError with no Base constant @DL-379', () => {
    const { text } = parsed('docs/specs/api-sources/schema.d.ts');
    expect(declaredClass('schema.d.ts', 'ParseError')).toBe(PARSE_ERROR_CLASS);
    expect(text).not.toContain('ParseErrorBase');
    expect(SPEC_TEXT).not.toContain('ParseErrorBase');
  });

  it('[ASE-589-2] timeout aborts the op with TimeoutLimitError as the reason @DL-144', () => {
    const text = documented('core.d.ts', 'timeout');
    expect(text).toContain("the op's signal is aborted (reason: a `TimeoutLimitError`)");
    expect(SPEC_TEXT).toContain(text);
    expect(abortReasonRows('`timeout`')).toStrictEqual([
      '| A `TimeoutLimitError` instance | `timeout`, on the op it stops |',
    ]);
  });

  it('[ASE-589-3] [regression] the type-only brands stay unexported @DL-434', () => {
    expect(documented('config.d.ts', 'secretType')).toBe(
      'declare const secretType: unique symbol;',
    );
    expect(documented('core.d.ts', 'resourceBrand')).toBe(
      'declare const resourceBrand: unique symbol;',
    );
    expect(locallyExported('config.d.ts')).not.toContain('secretType');
    expect(locallyExported('core.d.ts')).not.toContain('resourceBrand');
  });

  it('[ASE-06] no line says that asResult was dropped @DL-153', () => {
    expect(staleLines(RESULT_DROPPED, 'DL-153')).toStrictEqual([]);
  });

  it('[ASE-07] a line on the dropped SQL isTransient names the one of core @DL-169', () => {
    expect(staleLines(TRANSIENT_DROPPED, 'DL-169')).toStrictEqual([]);
  });

  it('[ASE-08] each line on the airlock ending names its decision, also the row of the question @DL-201', () => {
    const rows = SPEC_TEXT.split('\n').filter((line) => line.startsWith(AIRLOCK_ROW));
    expect(rows).toHaveLength(1);
    expect(staleLines(AIRLOCK_ENDING, 'DL-201')).toStrictEqual([]);
  });

  it('[ASE-09] each airlock overload keeps every classified failure in its failure type @DL-201', () => {
    expect(airlockReturns()).toStrictEqual(['Airlock<C>', 'Airlock<C>', 'Airlock<C>']);
  });

  it('[ASE-10] core states the typed ending of an airlock and its decision @DL-201', () => {
    const { text } = parsed(CORE_SOURCE);
    const named = text.split('\n').filter((line) => AIRLOCK_ENDING.test(line));
    expect(named.map((line) => line.includes('DL-201'))).toStrictEqual([true]);
    expect(named.filter((line) => line.includes('(open)'))).toStrictEqual([]);
    expect(text).toContain('(`err(last)`)');
  });

  it('[ASE-958-1] schedule declares DEFAULT_RETRY_AFTER with a doc line @DL-356', () => {
    const text = documented('schedule.d.ts', 'DEFAULT_RETRY_AFTER');
    expect(text.startsWith('/**')).toBe(true);
    expect(text).toContain(
      'export declare const DEFAULT_RETRY_AFTER: (failure: unknown) => number | undefined;',
    );
    expect(SPEC_TEXT).toContain(text);
  });

  it('[ASE-958-2] the retryAfter option names its default reader and its decided name @DL-168', () => {
    const text = optionDoc('schedule.d.ts', 'RetryOptions', 'retryAfter');
    expect(text).toContain('Default: `DEFAULT_RETRY_AFTER`');
    expect(text).toContain('DL-168 decided the field name `retryAfter`');
  });

  it('[ASE-958-3] the schedule surface counts DEFAULT_RETRY_AFTER and has no export limit @DL-356', () => {
    const section = partOf(SPEC_TEXT, '<!-- file: phase2/api/schedule.md -->', '<!-- file: ');
    expect(section).toContain('\n### 2.1 Exports (15 runtime, 20 type-only)\n');
    const exportsPart = partOf(section, '\n### 2.1 ', '\n### ');
    expect(tableRows(exportsPart, '| Export |')).toContain('\n| `DEFAULT_RETRY_AFTER` | const |');
    const budgetPart = partOf(section, '\n### 2.2 Export budget\n', '\n## ');
    expect(tableRows(budgetPart, '| Measure |')).toContain(
      '\n| Runtime exports | no limit (DL-356; replaces the proposed cap of Q-API-schedule-04) | 15 |',
    );
    expect(partOf(section, '\n## Self-check', '\n## ')).toContain(
      '`schedule.d.ts`: **15** (no export limit',
    );
  });
});

const SQL_COMMON = 'recipe-sql-common.d.ts';
const FAILURE_NAMES = [
  'ConnectionFailed',
  'CommitOutcomeUnknown',
  'Deadlock',
  'SerializationFailure',
  'DbTimeout',
  'UniqueViolation',
  'ConstraintViolation',
  'DbError',
];
const TRANSIENT_NAMES = 'ConnectionFailed | Deadlock | SerializationFailure | DbTimeout';
const TAGS = FAILURE_NAMES.map((name) => `\`${name}\``).join(', ');
const SEVEN_SQL_CLASSES =
  /\b(?:seven|7)\s+(?:(?:sql|flat|recipe|integration|failure|`NamedError`)\s+)*(?:tags?|classes|failures?)\b|\ball seven extend `Error`|\b(?:unions? of|one of) the seven\b/iu;

function sqlSection(name: string): string {
  return partOf(
    SPEC_TEXT,
    `<!-- file: phase2/api/adapter-${name}.md -->`,
    '<!-- file: ',
  ).replaceAll('\r\n', '\n');
}

function sqlSource(name: string): string {
  return parsed(`docs/specs/api-sources/${name}`).text.replaceAll('\r\n', '\n');
}

function sqlLine(text: string, prefix: string): string {
  const lines = text.split('\n').filter((line) => line.startsWith(prefix));
  expect(lines.map((line) => line.slice(0, prefix.length))).toStrictEqual([prefix]);
  return lines[0] ?? '';
}

function sqlErrors(): string {
  const bundle = readFileSync(path.join(SCAN_ROOT, 'docs/conversion/C29-effect-sql-01.md'), 'utf8');
  return partOf(bundle, '<!-- file: api/packages/effect/sql/SqlError.md -->', '<!-- file: ');
}

describe('SQL failure contracts', () => {
  it('[ASE-1375-1] the unknown commit outcome keeps the code without a transient flag @DL-234', () => {
    const declaration = documented(SQL_COMMON, 'CommitOutcomeUnknown').replaceAll('\r\n', '\n');
    expect(declaration.startsWith('/**')).toBe(true);
    expect(declaration).toContain(
      'export declare class CommitOutcomeUnknown extends Error implements NamedError<"CommitOutcomeUnknown">',
    );
    expect(declaration).toContain('readonly code?: string;');
    expect(declaration).not.toContain('readonly transient');
    expect(declaration).toContain('readonly cause: unknown;');
    expect(declaration).toContain('toJSON(): DbFailureJson<"CommitOutcomeUnknown">;');
    expect(sqlSection('sql-common')).toContain(declaration);
  });

  it('[ASE-1375-2] both copies have eight failure members and four transient members @DL-234', () => {
    for (const text of [sqlSource(SQL_COMMON), sqlSection('sql-common')]) {
      expect(sqlLine(text, 'export type DbFailure =')).toBe('export type DbFailure =');
      expect(text).toContain(`export type DbFailure =\n  | ${FAILURE_NAMES.join('\n  | ')};`);
      expect(sqlLine(text, 'export type TransientDbFailure =')).toBe(
        `export type TransientDbFailure = ${TRANSIENT_NAMES};`,
      );
    }
  });

  it('[ASE-1375-3] both integrations publish eleven values including nine shared values @DL-234', () => {
    for (const name of ['kysely', 'drizzle']) {
      const section = sqlSection(name);
      for (const [prefix, text] of [
        ['recipe', sqlSource(`recipe-${name}.d.ts`)],
        ['adapter', section],
      ] as const) {
        expect(sqlLine(text, ' * Runtime exports:')).toContain(
          '11 (`transaction`, `query`, `toDbFailure` and the eight failure',
        );
        expect(text).toContain(
          `export {\n  ${FAILURE_NAMES.join(',\n  ')},\n  toDbFailure,\n} from "./${prefix}-sql-common.js";`,
        );
      }
      expect(sqlLine(section, '| Failures and classification (shared) |')).toContain(
        `${TAGS}, \`toDbFailure\``,
      );
      expect(sqlLine(section, '| Runtime exports |')).toContain(
        '| 11 | within budget, 1 to spare |',
      );
      expect(sqlLine(section, '- Runtime exports in')).toContain(
        `**11** (transaction, query, ${FAILURE_NAMES.join(', ')}, toDbFailure;`,
      );
    }
    const shared = sqlSection('sql-common');
    expect(sqlLine(shared, '| Failures |')).toContain(`${TAGS}, \`DbFailure\``);
    expect(sqlLine(shared, '- Runtime exports:')).toContain(
      'Kysely 11, Drizzle 11 (9 of them shared',
    );
    for (const text of [shared, sqlSource(SQL_COMMON)]) {
      expect(sqlLine(text, ' * Runtime exports defined here')).toContain(
        '9 — the eight failure classes',
      );
    }
  });

  it('[ASE-1375-4] SQL failure counts exclude unrelated quantities @DL-234', () => {
    expect(SEVEN_SQL_CLASSES.test('seven SQL failure classes')).toBe(true);
    const classifierRow = 'Classifies any rejection into one of the seven; total, pure';
    expect(SEVEN_SQL_CLASSES.test(classifierRow)).toBe(true);
    expect(SEVEN_SQL_CLASSES.test('all seven options')).toBe(false);
    const sections = ['kysely', 'drizzle', 'sql-common'].flatMap((name) => [
      sqlSection(name),
      sqlSource(`recipe-${name}.d.ts`),
    ]);
    for (const text of [...sections, sqlErrors(), sqlSource('recipe-sql.examples.ts')]) {
      expect(text.length).toBeGreaterThan(0);
      expect(text.split(/\r?\n/u).filter((line) => SEVEN_SQL_CLASSES.test(line))).toStrictEqual([]);
    }
  });

  it('[ASE-1375-5] all three wire examples include the unknown outcome without a constraint @DL-234', () => {
    for (const text of [
      sqlSource('recipe-sql.examples.ts'),
      sqlSection('kysely'),
      sqlSection('sql-common'),
    ]) {
      const wire = partOf(text, 'const DbFailureWire = ', '\n]);');
      const row = sqlLine(wire, '  z.object({ name: z.enum(["ConnectionFailed"');
      expect(row).toContain(
        '["ConnectionFailed", "CommitOutcomeUnknown", "Deadlock", "SerializationFailure", "DbTimeout", "DbError"]',
      );
      expect(row).not.toContain('constraint');
    }
  });

  it('[ASE-1375-6] C29 distinguishes the runner from the classifier in both forms @DL-234', () => {
    const section = sqlErrors();
    for (const prefix of [
      '| `ConnectionError` | class',
      '- `SqlError.ConnectionError`',
      '| `SqlErrorReason` | type',
      '- `SqlError.SqlErrorReason` (type)',
      '| `SqlError` | class',
      '- `SqlError.SqlError`',
    ]) {
      const line = sqlLine(section, prefix).replaceAll('\\|', '|');
      expect(line).toContain('only the runner reports `CommitOutcomeUnknown`');
      expect(line).toContain('raw driver `code`');
      expect(line).toContain('never retries it');
      expect(line).not.toContain('built by `toDbFailure(cause)`');
      if (prefix.includes('ConnectionError')) {
        expect(line).toContain('nothing was committed');
      } else if (prefix.includes('SqlErrorReason')) {
        expect(line).toContain(`type DbFailure = ${FAILURE_NAMES.join(' | ')}\``);
      } else {
        expect(line).toContain(TAGS);
      }
    }
  });

  it('[ASE-1375-7] only the transaction knows that COMMIT was sent @DL-234', () => {
    for (const text of [sqlSource('recipe-kysely.d.ts'), sqlSection('kysely')]) {
      expect(text).toContain('and other COMMIT failures use `toDbFailure(cause)`.');
      expect(text).toContain('connection loss after COMMIT was sent as `CommitOutcomeUnknown`');
      expect(text).not.toContain('BEGIN, SAVEPOINT and COMMIT failures are');
    }
    const shared = sqlSection('sql-common');
    const commit = sqlLine(shared, '- **S-sql-05 ');
    expect(commit).toContain('only the runner reports `CommitOutcomeUnknown`');
    expect(commit).toContain('raw driver `code`');
    expect(commit).toContain('never retries it');
    expect(commit).toContain('Other COMMIT failures use `toDbFailure(cause)`');
    expect(commit).not.toContain('settles `failure` with `toDbFailure(cause)`');
    const rule = sqlLine(shared, '- **S-sql-18 ');
    expect(rule).toContain(`A \`DbFailure\` is exactly one of ${TAGS} (catch-all).`);
    expect(rule).toContain('`toDbFailure(cause)` alone never returns `CommitOutcomeUnknown`');
    expect(partOf(rule, 'safe to repeat, ', ', carry')).toBe(
      '`ConnectionFailed`, `Deadlock`, `SerializationFailure` and `DbTimeout`',
    );
    expect(sqlLine(shared, '| `CommitOutcomeUnknown` | `cause`')).toContain('| no |');
    expect(sqlLine(shared, '3. `toDbFailure(cause)`')).toContain(
      'Only the runner can report `CommitOutcomeUnknown`',
    );
    expect(sqlLine(shared, '| D-57 |')).toContain('Only the runner reports `CommitOutcomeUnknown`');
    const comparison = sqlLine(shared, '- **C29 `SqlError#*`');
    expect(comparison).toContain(
      'B-toDbFailure-misc02-01 covers only the results of `toDbFailure(cause)`',
    );
    expect(comparison).toContain('Only the transaction runner can add `CommitOutcomeUnknown`');
    for (const prefix of ['- **BP-05 ', '| Q-API-sql-15 |']) {
      expect(sqlLine(shared, prefix)).toContain('`CommitOutcomeUnknown`');
    }
  });
});

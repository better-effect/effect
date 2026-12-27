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
  if (ts.isFunctionDeclaration(statement)) {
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
});

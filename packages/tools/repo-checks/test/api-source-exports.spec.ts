import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { SCAN_ROOT, parsed } from './support/source-scan.ts';

const SPEC_TEXT = readFileSync(path.join(SCAN_ROOT, 'docs/specs/api-spec-all.md'), 'utf8');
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

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { SCAN_ROOT, parsed } from './support/source-scan.ts';

const SPEC_TEXT = readFileSync(path.join(SCAN_ROOT, 'docs/specs/api-spec-all.md'), 'utf8');
const RESULT_DROPPED = /(?:asResult|settle)`? (?:is|was) dropped/u;
const TRANSIENT_DROPPED =
  /`isTransient`(?: and its parameter type `MaybeTagged`)? (?:(?:was|were) )?(?:dropped|no longer exists)/u;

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

  it('[ASE-958-1] schedule declares DEFAULT_RETRY_AFTER with a doc line @DL-356', () => {
    const text = documented('schedule.d.ts', 'DEFAULT_RETRY_AFTER');
    expect(text.startsWith('/**')).toBe(true);
    expect(text).toContain(
      'export declare const DEFAULT_RETRY_AFTER: (failure: unknown) => number | undefined;',
    );
    expect(SPEC_TEXT).toContain(text);
  });

  it('[ASE-958-2] the retryAfter option names its default reader and its decided name @DL-168', () => {
    const { text } = parsed('docs/specs/api-sources/schedule.d.ts');
    expect(text).toContain('Default: `DEFAULT_RETRY_AFTER`');
    expect(text).toContain('DL-168 decided the field name `retryAfter`');
  });

  it('[ASE-958-3] the schedule surface counts DEFAULT_RETRY_AFTER and has no export limit @DL-356', () => {
    expect(SPEC_TEXT).toContain('### 2.1 Exports (13 runtime, 19 type-only)');
    expect(SPEC_TEXT).toContain('| `DEFAULT_RETRY_AFTER` | const |');
    expect(SPEC_TEXT).toContain('| Runtime exports | no limit (DL-356) | 13 |');
    expect(SPEC_TEXT).toContain('`schedule.d.ts`: **13** (no export limit');
  });
});

import { assert, describe, expect, it } from '@rstest/core';
import { reportsOf } from './support/guard-copy-lint.ts';
import type { Report } from './support/guard-copy-lint.ts';

type MessageId = 'sharedName' | 'recordShape' | 'errorMessageShape';

type Expected = readonly [id: MessageId, at: string, after?: string];

function positionOf(code: string, [id, at, after]: Expected): Report {
  const from = after === undefined ? 0 : code.indexOf(after) + after.length;
  const index = code.indexOf(at, from);
  assert(index >= 0, `the source does not hold ${at}`);
  const before = code.slice(0, index).split('\n');
  return [id, before.length, (before.at(-1) ?? '').length + 1];
}

function expectReports(code: string, ...expected: readonly Expected[]): void {
  expect(reportsOf(code), code).toStrictEqual(expected.map((entry) => positionOf(code, entry)));
}

function expectSilent(...sources: readonly string[]): void {
  for (const code of sources) expectReports(code);
}

describe('no-guard-copy', () => {
  it('[GC-01] [regression] a function declaration named after a shared guard is reported at its name', () => {
    expectReports('function isRecord(value: unknown): boolean { return Boolean(value); }', [
      'sharedName',
      'isRecord',
    ]);
    expectReports('export function messageOf(thrown: unknown): string { return String(thrown); }', [
      'sharedName',
      'messageOf',
    ]);
    expectReports('function codeOf(e: unknown) { return undefined; }', ['sharedName', 'codeOf']);
    expectReports('function propertyOf(v: unknown, k: string): unknown { return k; }', [
      'sharedName',
      'propertyOf',
    ]);
  });

  it('[GC-02] [regression] a const arrow or function expression named after a shared guard is reported once, at its name', () => {
    expectReports('const isList = (v: unknown) => Array.isArray(v);', ['sharedName', 'isList']);
    expectReports('export const errorCode = function (e: unknown) { return undefined; };', [
      'sharedName',
      'errorCode',
    ]);
    expectReports("const isRecord = (v: unknown) => typeof v === 'object' && v !== null;", [
      'sharedName',
      'isRecord',
    ]);
  });

  it('[GC-03] [regression] a function whose only work is the record check is reported, whatever its name', () => {
    expectReports(
      "function isJson(value: unknown): value is Json {\n  return typeof value === 'object' && value !== null && !Array.isArray(value);\n}",
      ['recordShape', 'isJson'],
    );
    expectReports(
      "const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null;",
      ['recordShape', 'isFields'],
    );
    expectReports("function isBag(v: unknown) { return v !== null && typeof v === 'object'; }", [
      'recordShape',
      'isBag',
    ]);
  });

  it('[GC-04] [regression] the inline errorMessage ternary is reported at the ternary', () => {
    expectReports('const text = error instanceof Error ? error.message : String(error);', [
      'errorMessageShape',
      'error instanceof',
    ]);
    expectReports('log(`failed: ${e instanceof Error ? e.message : String(e)}`);', [
      'errorMessageShape',
      'e instanceof',
    ]);
  });

  it('[GC-05] [regression] imports, re-exports, calls, keys, methods and different shapes are silent', () => {
    expectSilent(
      "import { isRecord, errorMessage } from '@better-effect/kernel/guards';\nisRecord(x);\nerrorMessage(e);",
      "export { isRecord } from '@better-effect/kernel/guards';",
      'const table = { isRecord: 1, messageOf: 2 };',
      'class Reader {\n  isRecord(): boolean { return true; }\n}',
      "function isNode(v: unknown) { return typeof v === 'object' && v !== null && 'type' in v; }",
      "function isMaybe(v: unknown) { return typeof v === 'object' || v === null; }",
      "const text = e instanceof Error ? e.message : 'unknown';",
      'const text = e instanceof Error ? e.stack : String(e);',
      'const text = e instanceof Error ? other.message : String(e);',
      'const text = String(e);',
    );
  });

  it('[GC-06] [regression] the canonical guards module is silent', () => {
    const source =
      "export function isRecord(value: unknown): boolean {\n  return typeof value === 'object' && value !== null && !Array.isArray(value);\n}\nexport const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));";
    expect(reportsOf(source, 'packages/kernel/src/guards.ts')).toStrictEqual([]);
    expect(reportsOf(source, `${process.cwd()}/packages/kernel/src/guards.ts`)).toStrictEqual([]);
    expect(reportsOf(source, 'packages/cli/src/guards.ts')).toHaveLength(2);
  });

  it('[GC-07] [regression] anonymous, empty and odd functions do not crash the rule and stay silent', () => {
    expectSilent(
      'export default function () {}',
      'function isAnything() {}',
      'const isEmpty = () => {};',
      "function check(v: unknown) { if (v) return typeof v === 'object' && v !== null; return false; }",
      'const [isRecordLike] = list;',
      'const text = e instanceof Error ? e.message : String();',
    );
  });
});

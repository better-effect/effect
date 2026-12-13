import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DOC_GATE_PENDING, DOC_HINT, declarationKindAt, docOutcome } from '../api-report-docs.ts';
import { REPOSITORY_ROOT, command, reported } from './support/api-report-fixtures.ts';

const DOCUMENTED_FUNCTION =
  '/** Adds one. */\nexport declare function inc(value: number): number;\n';

const UNDOCUMENTED_FUNCTION = 'export declare function inc(value: number): number;\n';

describe('api-report checks docs on public exports (DL-217)', () => {
  it('[DC-01] [regression] a documented public function passes', async () => {
    const root = await reported(DOCUMENTED_FUNCTION);
    expect(command(root).status).toBe(0);
  });

  it('[DC-02] an undocumented public function fails with a fix hint', async () => {
    const root = await reported(UNDOCUMENTED_FUNCTION);
    const result = command(root);
    expect(result.status).toBe(1);
    expect(result.output).toContain(
      `packages/demo/dist/index.d.ts:1: ae-undocumented Missing documentation for "inc". ${DOC_HINT}`,
    );
  });

  const invalidComments: readonly (readonly [string, string])[] = [
    ['line comment', '// Adds one.'],
    ['plain block comment', '/* Adds one. */'],
    ['empty doc block', '/** */'],
    ['doc block without a summary', '/** @param value - the number */'],
  ];

  it('[DC-03] comments without a summary do not document a public function', async () => {
    const results: {
      readonly label: string;
      readonly output: string;
      readonly status: number | null;
    }[] = [];
    for (const [label, comment] of invalidComments) {
      const root = await reported(`${comment}\n${UNDOCUMENTED_FUNCTION}`);
      const result = command(root);
      results.push({ label, ...result });
    }
    expect(results.map(({ label, status }) => [label, status])).toEqual(
      invalidComments.map(([label]) => [label, 1]),
    );
    expect(
      results.map(({ output }) =>
        output.includes(
          `packages/demo/dist/index.d.ts:2: ae-undocumented Missing documentation for "inc". ${DOC_HINT}`,
        ),
      ),
    ).toEqual([true, true, true, true]);
  });

  it('[DC-04] [regression] documented exports may have uncommented members', async () => {
    const declarations = [
      '/** A reusable pool. */',
      'export interface Pool {',
      '  readonly name: string;',
      '  release(): void;',
      '}',
      '/** A storage container. */',
      'export declare class Store {',
      '  write(value: string): void;',
      '}',
      '',
    ].join('\n');
    expect(command(await reported(declarations)).status).toBe(0);
  });

  it('[DC-05] documented overloads pass and each missing overload is reported', async () => {
    const documented = [
      '/** Selects a value. */',
      'export declare function pick(value: string): string;',
      '/** Selects a number. */',
      'export declare function pick(value: number): number;',
      '',
    ].join('\n');
    const root = await reported(documented);
    expect(command(root).status).toBe(0);
    const missingSecond = [
      '/** Selects a value. */',
      'export declare function pick(value: string): string;',
      'export declare function pick(value: number): number;',
      '',
    ].join('\n');
    const result = command(await reported(missingSecond));
    expect(result.status).toBe(1);
    expect(result.output).toContain(
      `packages/demo/dist/index.d.ts:3: ae-undocumented Missing documentation for "pick". ${DOC_HINT}`,
    );
  });

  const undocumentedDeclarations: readonly (readonly [string, string, string])[] = [
    ['a const', 'LIMIT', 'export declare const LIMIT = 3;\n'],
    ['a type alias', 'Size', 'export type Size = number;\n'],
    ['a class', 'Pool', 'export declare class Pool {}\n'],
    ['an enum', 'Mode', 'export declare enum Mode { A = 0 }\n'],
  ];

  it('[DC-06] public declaration kinds fail while member gaps do not', async () => {
    const documentedEnum = '/** A mode. */\nexport declare enum Mode {\n  A = 0,\n  B = 1\n}\n';
    expect(command(await reported(documentedEnum)).status).toBe(0);
    const documentedType =
      '/** A record. */\nexport type RecordValue = {\n  readonly name: string;\n};\n';
    expect(command(await reported(documentedType)).status).toBe(0);
    const results: {
      readonly label: string;
      readonly name: string;
      readonly output: string;
      readonly status: number | null;
    }[] = [];
    for (const [label, name, missing] of undocumentedDeclarations) {
      const root = await reported(missing);
      const result = command(root);
      results.push({ label, name, ...result });
    }
    expect(results.map(({ label, status }) => [label, status])).toEqual(
      undocumentedDeclarations.map(([label]) => [label, 1]),
    );
    expect(results.map(({ output, name }) => output.includes(`"${name}"`))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(results[3]?.output.includes('"A"')).toBe(false);
  });

  const declarationPositions: readonly (readonly [number, number, string])[] = [
    [2, 1, 'export'],
    [3, 1, 'export'],
    [4, 1, 'export'],
    [5, 1, 'export'],
    [6, 3, 'member'],
    [7, 3, 'member'],
    [9, 3, 'export'],
    [10, 3, 'member'],
    [1, 1, 'unknown'],
    [13, 1, 'unknown'],
  ];

  it('[DC-07] declaration positions distinguish exports and members', () => {
    const declarations = [
      '/** A function. */',
      'export declare function inc(): number;',
      'export declare const LIMIT: number;',
      'export type Size = number;',
      'export declare class Store {',
      '  write(): void;',
      '  readonly value: string;',
      '}',
      'export declare enum Mode {',
      '  A = 0,',
      '  B = 1',
      '}',
    ].join('\n');
    expect(
      declarationPositions.map(([line, column]) => declarationKindAt(declarations, line, column)),
    ).toEqual(declarationPositions.map(([, , kind]) => kind));
  });

  it('[DC-08] pending packages need a gap while other packages fail on one', () => {
    expect(docOutcome('demo', ['one', 'two'], ['demo'])).toEqual([]);
    expect(docOutcome('demo', [], ['demo'])).toEqual([
      'demo is on DOC_GATE_PENDING but has no undocumented public export: remove it from the list in tools/scripts/api-report-docs.ts',
    ]);
    expect(docOutcome('demo', ['one'], [])).toEqual(['one']);
    expect(docOutcome('demo', [], [])).toEqual([]);
  });

  it('[DC-09] [regression] pending packages are sorted and have manifests', () => {
    expect(DOC_GATE_PENDING).toEqual([...DOC_GATE_PENDING].toSorted());
    expect(new Set(DOC_GATE_PENDING).size).toBe(DOC_GATE_PENDING.length);
    expect(DOC_GATE_PENDING).not.toContain('sync');
    expect(
      DOC_GATE_PENDING.every((name) =>
        existsSync(path.join(REPOSITORY_ROOT, 'packages', name, 'package.json')),
      ),
    ).toBe(true);
  });
});

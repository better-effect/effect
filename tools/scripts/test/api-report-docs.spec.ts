import { describe, expect, it } from '@rstest/core';
import { DOC_HINT, declarationKindAt, docVerdict, sourceFileOf } from '../api-report-docs.ts';
import type { DocFinding } from '../api-report-docs.ts';
import { command, reported } from './support/api-report-fixtures.ts';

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

  it('[DC-13] [regression] exported declarations in a namespace are exports and interface properties are members', () => {
    const declarations = [
      'export interface Registry {',
      '  readonly value: string;',
      '}',
      'export namespace Registry {',
      "  export const value = 'ready';",
      '}',
    ].join('\n');
    const positions = [
      [1, 1, 'export'],
      [2, 3, 'member'],
      [4, 1, 'export'],
      [5, 3, 'export'],
    ] as const;
    expect(
      positions.map(([line, column]) => declarationKindAt(declarations, line, column)),
    ).toEqual(positions.map(([, , kind]) => kind));
  });

  const LAYOUT = { distDir: 'packages/demo/dist', sourceDir: 'packages/demo/src' };
  const finding = (file: string): DocFinding => ({ file, text: `${file}:1: ae-undocumented` });
  const mapped = (file: string): string | undefined =>
    sourceFileOf(file, LAYOUT, (candidate) => candidate.endsWith('.ts'));

  it('[DC-08] a finding fails when its source file is a changed path and only warns otherwise (valid and invalid)', () => {
    const found = [finding('packages/demo/dist/a.d.ts'), finding('packages/demo/dist/b.d.ts')];
    const verdict = docVerdict(found, {
      project: 'demo',
      changed: ['packages/demo/src/a.ts'],
      sourceOf: mapped,
    });

    expect(verdict.failures).toEqual([found[0]?.text]);
    expect(verdict.warnings).toEqual([found[1]?.text]);
    expect(verdict.notes).toEqual([]);
    expect(docVerdict([], { project: 'demo', changed: [], sourceOf: mapped })).toEqual({
      failures: [],
      warnings: [],
      notes: [],
    });
  });

  it('[DC-09] a change to project.json, package.json, tests or docs does not make a finding fail (valid)', () => {
    const found = [finding('packages/demo/dist/a.d.ts')];
    const changed = [
      'packages/demo/project.json',
      'packages/demo/package.json',
      'packages/demo/test/a.spec.ts',
      'packages/demo/docs/a.md',
    ];

    expect(docVerdict(found, { project: 'demo', changed, sourceOf: mapped })).toEqual({
      failures: [],
      warnings: [found[0]?.text],
      notes: [],
    });
    expect(docVerdict(found, { project: 'demo', changed, sourceOf: () => undefined })).toEqual({
      failures: [],
      warnings: [found[0]?.text],
      notes: [
        'packages/demo/dist/a.d.ts has no source file: judged by the src folder of package demo',
      ],
    });
  });

  it('[DC-10] a dist file with no source file is judged by the src files of its package and named in a note (invalid)', () => {
    const found = [finding('packages/demo/dist/gen.d.ts')];
    const verdict = docVerdict(found, {
      project: 'demo',
      changed: ['packages/demo/src/other.ts'],
      sourceOf: () => undefined,
    });

    expect(verdict.failures).toEqual([found[0]?.text]);
    expect(verdict.notes).toHaveLength(1);
  });

  it('[DC-11] unknown changed paths fail every finding (invalid)', () => {
    const found = [finding('packages/demo/dist/a.d.ts')];

    expect(docVerdict(found, { project: 'demo', changed: undefined, sourceOf: mapped })).toEqual({
      failures: [found[0]?.text],
      warnings: [],
      notes: [],
    });
  });

  it('[DC-12] a declaration file maps to the source file of the build layout, and to nothing else (valid and exceptional)', () => {
    expect(mapped('packages/demo/dist/a.d.ts')).toBe('packages/demo/src/a.ts');
    expect(mapped('packages/demo/dist/rules/b.d.ts')).toBe('packages/demo/src/rules/b.ts');
    expect(mapped('packages/demo/dist/a.js')).toBeUndefined();
    expect(mapped('packages/other/dist/a.d.ts')).toBeUndefined();
    expect(sourceFileOf('packages/demo/dist/a.d.ts', LAYOUT, () => false)).toBeUndefined();
  });
});

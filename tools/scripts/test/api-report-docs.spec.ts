import { describe, expect, it } from '@rstest/core';
import {
  DOC_HINT,
  declarationKindAt,
  docVerdict,
  sourceFileOf,
  undocumentedExports,
} from '../api-report-docs.ts';
import type { DocFinding } from '../api-report-docs.ts';
import {
  MANIFEST,
  REPORT,
  command,
  fixture,
  read,
  reportOf,
  reported,
  useApiReportSandbox,
} from './support/api-report-fixtures.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';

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

  it('[DC-15] [regression] exported declarations in a namespace are exports and interface properties are members', () => {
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

  const LAYOUT = { distDir: 'packages/kernel/dist', sourceDir: 'packages/kernel/src' };
  const finding = (file: string): DocFinding => ({ file, text: `${file}:1: ae-undocumented` });
  const mapped = (file: string): string | undefined =>
    sourceFileOf(file, LAYOUT, (candidate) => candidate.endsWith('.ts'));
  const KERNEL_EXPORTS = { 'packages/kernel/src/index.ts': ['x'] };

  it('[DC-08] [regression] a finding fails when its source file is a changed path and only warns otherwise (valid and invalid)', () => {
    const found = [finding('packages/kernel/dist/a.d.ts'), finding('packages/kernel/dist/b.d.ts')];
    const verdict = docVerdict(found, {
      project: 'kernel',
      changed: ['packages/kernel/src/a.ts'],
      publicExports: KERNEL_EXPORTS,
      sourceOf: mapped,
    });

    expect(verdict.failures).toEqual([found[0]?.text]);
    expect(verdict.warnings).toEqual([found[1]?.text]);
    expect(verdict.notes).toEqual([]);
    expect(
      docVerdict([], { project: 'kernel', changed: [], publicExports: {}, sourceOf: mapped }),
    ).toEqual({
      failures: [],
      warnings: [],
      notes: [],
    });
  });

  it('[DC-09] [regression] a change to project.json, package.json, tests or docs does not make a finding fail (valid)', () => {
    const found = [finding('packages/kernel/dist/a.d.ts')];
    const changed = [
      'packages/kernel/project.json',
      'packages/kernel/package.json',
      'packages/kernel/test/a.spec.ts',
      'packages/kernel/docs/a.md',
    ];

    expect(
      docVerdict(found, {
        project: 'kernel',
        changed,
        publicExports: KERNEL_EXPORTS,
        sourceOf: mapped,
      }),
    ).toEqual({
      failures: [],
      warnings: [found[0]?.text],
      notes: [],
    });
    expect(
      docVerdict(found, {
        project: 'kernel',
        changed,
        publicExports: KERNEL_EXPORTS,
        sourceOf: () => undefined,
      }),
    ).toEqual({
      failures: [],
      warnings: [found[0]?.text],
      notes: [
        'packages/kernel/dist/a.d.ts has no source file: judged by the src folder of package kernel',
      ],
    });
  });

  it('[DC-10] [regression] a dist file with no source file is judged by the src files of its package and named in a note (invalid)', () => {
    const found = [finding('packages/kernel/dist/gen.d.ts')];
    const verdict = docVerdict(found, {
      project: 'kernel',
      changed: ['packages/kernel/src/other.ts'],
      publicExports: KERNEL_EXPORTS,
      sourceOf: () => undefined,
    });

    expect(verdict.failures).toEqual([found[0]?.text]);
    expect(verdict.notes).toHaveLength(1);
  });

  it('[DC-11] [regression] unknown changed paths fail every finding (invalid)', () => {
    const found = [finding('packages/kernel/dist/a.d.ts')];

    expect(
      docVerdict(found, {
        project: 'kernel',
        changed: undefined,
        publicExports: {},
        sourceOf: mapped,
      }),
    ).toEqual({
      failures: [found[0]?.text],
      warnings: [],
      notes: [],
    });
  });

  it('[DC-12] [regression] a declaration file maps to the source file of the build layout, and to nothing else (valid and exceptional)', () => {
    expect(mapped('packages/kernel/dist/a.d.ts')).toBe('packages/kernel/src/a.ts');
    expect(mapped('packages/kernel/dist/rules/b.d.ts')).toBe('packages/kernel/src/rules/b.ts');
    expect(mapped('packages/kernel/dist/a.js')).toBeUndefined();
    expect(mapped('packages/other/dist/a.d.ts')).toBeUndefined();
    expect(sourceFileOf('packages/kernel/dist/a.d.ts', LAYOUT, () => false)).toBeUndefined();
  });

  const CLI_LAYOUT = { distDir: 'packages/cli/dist', sourceDir: 'packages/cli/src' };
  const cliSource = (file: string): string | undefined =>
    sourceFileOf(file, CLI_LAYOUT, (candidate) => !candidate.includes('/gen.'));

  it('[DC-13] a package with no public entry gets no failure, no warning and no note (valid)', () => {
    const found = [
      finding('packages/cli/dist/ports.d.ts'),
      finding('packages/cli/dist/polish.d.ts'),
      finding('packages/cli/dist/gen.d.ts'),
    ];
    const verdict = docVerdict(found, {
      project: 'cli',
      changed: ['packages/cli/src/ports.ts'],
      publicExports: {},
      sourceOf: cliSource,
    });

    expect(verdict).toEqual({ failures: [], warnings: [], notes: [] });
  });

  it.each([
    ['another package', 'packages/other/src/index.ts'],
    ['the test folder of the package', 'packages/kernel/test/index.ts'],
    ['a folder whose name starts with src', 'packages/kernel/src2/index.ts'],
  ] as const)(
    '[DC-20] a listed file of %s does not make the package public (invalid)',
    (_what, listed) => {
      const verdict = docVerdict([finding('packages/kernel/dist/a.d.ts')], {
        project: 'kernel',
        changed: ['packages/kernel/src/a.ts'],
        publicExports: { [listed]: ['x'] },
        sourceOf: mapped,
      });

      expect(verdict).toEqual({ failures: [], warnings: [], notes: [] });
    },
  );

  const CACHE_FILE = 'packages/cache/src/b.ts';
  const KERNEL_FILE = 'packages/kernel/src/a.ts';
  const WIRE_FILE = 'packages/wire/src/b.ts';

  it.each([
    ['after a file of another package', [CACHE_FILE, KERNEL_FILE]],
    ['between files of other packages', [CACHE_FILE, KERNEL_FILE, WIRE_FILE]],
  ] as const)(
    '[DC-21] [regression] a listed file of the project %s makes it public (valid)',
    (_where, listed) => {
      const found = [{ file: 'packages/kernel/dist/a.d.ts', name: 'a', text: 'gap' }];
      const verdict = docVerdict(found, {
        project: 'kernel',
        changed: [KERNEL_FILE],
        publicExports: Object.fromEntries(listed.map((file) => [file, ['a']])),
        sourceOf: mapped,
      });

      expect(verdict).toEqual({ failures: ['gap'], warnings: [], notes: [] });
    },
  );

  it('[DC-14] [regression] unknown changed paths fail a finding of a package with no public entry (exceptional)', () => {
    const found = [finding('packages/cli/dist/ports.d.ts')];
    const verdict = docVerdict(found, {
      project: 'cli',
      changed: undefined,
      publicExports: {},
      sourceOf: cliSource,
    });

    expect(verdict).toEqual({ failures: [found[0]?.text], warnings: [], notes: [] });
  });

  const named = (name: string): DocFinding => ({
    file: 'packages/kernel/dist/a.d.ts',
    name,
    text: `a.d.ts: ${name}`,
  });

  it('[DC-15] a public export that no-comments accepts fails, and a name that it refuses is a note in place of a failure', () => {
    const verdict = docVerdict([named('listed'), named('deep')], {
      project: 'kernel',
      changed: ['packages/kernel/src/a.ts'],
      publicExports: { 'packages/kernel/src/a.ts': ['listed'] },
      sourceOf: mapped,
    });

    expect(verdict).toEqual({
      failures: ['a.d.ts: listed'],
      warnings: [],
      notes: [
        'packages/kernel/src/a.ts: deep needs no doc block, because no-comments refuses one: publicExportsOf does not list it',
      ],
    });
  });

  it('[DC-16] a finding holds the declared name of each kind of export, and no name for a position without one', () => {
    const file = '/r/packages/demo/dist/index.d.ts';
    const text = [
      'export declare function inc(): number;',
      'export declare const LIMIT: number;',
      'export declare class Store {}',
      'export interface Pool {}',
      'export type Size = number;',
      '',
    ].join('\n');
    const at = (line: number) => ({ file, line, column: 1, text: 'gap' });
    const texts = new Map([[file, text]]);
    expect(
      undocumentedExports([1, 2, 3, 4, 5, 9].map(at), texts, '/r').map(({ name }) => name),
    ).toStrictEqual(['inc', 'LIMIT', 'Store', 'Pool', 'Size', undefined]);
    expect(undocumentedExports([at(1)], new Map(), '/r')[0]?.name).toBeUndefined();
  });
});

describe('api-report judges a package by its listed public exports (DL-268)', () => {
  useApiReportSandbox();

  const SOURCE = 'packages/demo/src/index.ts';
  const PORTS = 'packages/cli/src/ports.ts';

  async function touched(extra: object): Promise<string> {
    const manifest = JSON.stringify({
      name: '@better-effect/demo',
      exports: { '.': { '@better-effect/source': './src/index.ts' } },
      publishConfig: {
        exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
      },
      ...extra,
    });
    const root = fixture(UNDOCUMENTED_FUNCTION, {
      [MANIFEST]: manifest,
      [SOURCE]: 'export function inc(value: number): number { return value; }\n',
    });
    const environment = isolatedGitEnvironment(root);
    fixtureGit(root, ['init', '--quiet'], environment);
    commitAll(root, {}, environment);
    fixtureGit(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD'], environment);
    await reportOf(root, 'demo', 'write');
    expect(read(root, REPORT)).toContain('inc');
    writeTree(root, {
      [SOURCE]: 'export function inc(value: number): number { return value + 1; }\n',
    });
    return root;
  }

  it('[DC-17] the verdict of a package follows its listed public exports and not its name', () => {
    const found = [{ file: 'packages/cli/dist/ports.d.ts', name: 'Ports', text: 'ports' }];
    const verdict = docVerdict(found, {
      project: 'cli',
      changed: [PORTS],
      publicExports: { [PORTS]: ['Ports'] },
      sourceOf: () => PORTS,
    });
    expect(verdict).toEqual({ failures: ['ports'], warnings: [], notes: [] });
  });

  it('[DC-18] a touched undocumented export fails when the manifest has no bin', async () => {
    const result = command(await touched({}));
    expect(result.output).toContain(
      `packages/demo/dist/index.d.ts:1: ae-undocumented Missing documentation for "inc". ${DOC_HINT}`,
    );
    expect(result.status).toBe(1);
  });

  it('[DC-19] [regression] the same export passes when the manifest has a bin', async () => {
    const result = command(await touched({ bin: { demo: './dist/main.js' } }));
    expect(result.output).toContain(`${REPORT}: unchanged`);
    expect(result.status).toBe(0);
  });
});

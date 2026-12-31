import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { configs, plugin, presets, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import { isRecord } from '../src/kit/ast.ts';
import { STRICT_TYPE_CHECKED_EXPECTED } from './support/strict-type-checked-expected.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const RECOMMENDED_JSON = path.join(PACKAGE_ROOT, 'presets/oxlint/recommended.json');
const CHILD_TIMEOUT_MS = 30_000;

const FLAT_ID = '@typescript-eslint/consistent-type-imports';
const NAMESPACE_ID = '@typescript-eslint/no-namespace';
const FLOATING_ID = '@typescript-eslint/no-floating-promises';
const MISUSED_ID = '@typescript-eslint/no-misused-promises';
const NAMING_ID = '@typescript-eslint/naming-convention';
const ASSERTION_ID = '@typescript-eslint/no-unsafe-type-assertion';
const STRICT_BOOLEAN_ID = '@typescript-eslint/strict-boolean-expressions';
const OXLINT_ID = 'typescript/consistent-type-imports';
const OXLINT_CODE = 'typescript(consistent-type-imports)';
const OPTIONS = { prefer: 'type-imports', fixStyle: 'separate-type-imports' };
const VALUE = ['error', OPTIONS];
const NAMING_OPTIONS_OF_TYPED: readonly unknown[] =
  borrowed.typed.find((rule) => rule.id === NAMING_ID)?.options ?? [];
const STRICT_BOOLEAN_VALUE = [
  'error',
  {
    allowString: false,
    allowNumber: false,
    allowNullableObject: true,
    allowNullableBoolean: true,
    allowNullableString: false,
    allowNullableNumber: false,
    allowNullableEnum: false,
    allowAny: false,
  },
];
const FLOATING_VALUE = ['error', { ignoreVoid: false, ignoreIIFE: false }];
const TYPESCRIPT_FILES = ['**/*.ts'];
const USER_PRESETS = ['recommended', 'strict', 'migrate-from-effect'] as const;
const TYPED_ERROR_RULES = {
  '@typescript-eslint/await-thenable': 'error',
  '@typescript-eslint/return-await': ['error', 'error-handling-correctness-only'],
  '@typescript-eslint/only-throw-error': 'error',
  '@typescript-eslint/prefer-promise-reject-errors': 'error',
  '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
  '@typescript-eslint/switch-exhaustiveness-check': [
    'error',
    { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: false },
  ],
  '@typescript-eslint/no-implied-eval': 'error',
} as const;
const STRICT_RULES = Object.fromEntries(
  STRICT_TYPE_CHECKED_EXPECTED.map(({ id, options }) => [
    `@typescript-eslint/${id}`,
    options.length === 0 ? 'error' : ['error', ...options],
  ]),
);
const OXLINT_PRESETS = [
  ['recommended', 69],
  ['migrate-from-effect', 81],
] as const;

const EMPTY_CATCH = ['error', { allowEmptyCatch: false }] as const;
const STRING_RUN = { 'no-eval': 'error', 'no-new-func': 'error' } as const;
const FINALLY_RULES = {
  'no-unsafe-finally': 'error',
  'no-async-promise-executor': 'error',
} as const;
const PROMISE_RUN = {
  'no-promise-executor-return': 'error',
  'preserve-caught-error': 'warn',
} as const;
const RECOMMENDED_LIMITS = {
  complexity: ['warn', 15],
  'max-depth': ['warn', 4],
  'max-lines-per-function': ['warn', { max: 600, skipBlankLines: true, skipComments: true }],
} as const;
const STRICT_LIMITS = {
  complexity: ['error', 10],
  'max-depth': ['error', 3],
  'max-lines-per-function': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
} as const;

const CORE_BORROWED: Readonly<
  Record<(typeof USER_PRESETS)[number], Readonly<Record<string, RuleEntry>>>
> = {
  recommended: { 'no-empty': EMPTY_CATCH, ...STRING_RUN, ...FINALLY_RULES, ...RECOMMENDED_LIMITS },
  strict: {
    'no-empty': EMPTY_CATCH,
    ...STRING_RUN,
    ...FINALLY_RULES,
    ...PROMISE_RUN,
    ...STRICT_LIMITS,
  },
  'migrate-from-effect': { 'no-empty': EMPTY_CATCH },
};

const PRESET_OPTIONS: typeof CORE_BORROWED = {
  recommended: { '@better-effect/prefer-zod-mini': ['warn', { validator: 'zod/mini' }] },
  strict: {
    '@better-effect/airlock-at-edges': ['error', { airlockDirs: ['airlocks'] }],
    '@better-effect/prefer-zod-mini': ['error', { validator: 'zod/mini' }],
  },
  'migrate-from-effect': {},
};

const TYPE_ONLY = "import { Foo } from './b.ts';\nexport const x: Foo = 1;\n";
const TYPED = "import type { Foo } from './b.ts';\nexport const x: Foo = 1;\n";
const VALUE_USE = "import { Foo } from './b.ts';\nexport const x = new Foo();\n";
const FLOATING_PROMISES = [
  'export async function f(): Promise<void> {}',
  'f();',
  'void f();',
  '[1].forEach(async () => {});',
  '',
].join('\n');
const VALID_PROMISES = [
  'export async function f(): Promise<void> {}',
  'await f();',
  '[1].forEach(() => {});',
  '',
].join('\n');
const JS_EVAL = 'export const run = (source) => eval(source);\n';
const SOURCES = { 'a.ts': TYPE_ONLY, 'b.ts': 'export type Foo = number;\n', 'c.ts': TYPED };
const TSCONFIG = {
  compilerOptions: {
    strict: true,
    module: 'nodenext',
    allowImportingTsExtensions: true,
    noEmit: true,
  },
  include: ['*.ts'],
};

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function eslintConfig(withPlugin: boolean): Linter.Config[] {
  const host = {
    files: TYPESCRIPT_FILES,
    languageOptions: { parser: tseslint.parser },
    ...(withPlugin ? { plugins: { '@typescript-eslint': tseslint.plugin } } : {}),
  };
  const all: readonly unknown[] = [host, ...configs.recommended];
  return all.filter(isLinterConfig);
}

function typeCheckedConfig(withProject: boolean, folder: string, name: string): Linter.Config[] {
  const host: Linter.Config = {
    files: TYPESCRIPT_FILES,
    languageOptions: {
      parser: tseslint.parser,
      ...(withProject
        ? {
            parserOptions: {
              project: path.join(folder, 'tsconfig.json'),
              tsconfigRootDir: folder,
              disallowAutomaticSingleRunInference: true,
            },
          }
        : {}),
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
  };
  const tiers: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;
  const all: readonly unknown[] = [host, ...(tiers[name] ?? [])];
  return all.filter(isLinterConfig);
}

function typeImportReports(messages: readonly Linter.LintMessage[]): readonly Linter.LintMessage[] {
  return messages.filter((message) => message.ruleId === FLAT_ID);
}

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-type-imports-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, name), text);
    }
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function runLinter(
  binary: 'oxlint' | 'rslint',
  args: readonly string[],
  folder: string,
): { readonly status: number | null; readonly stdout: string } {
  const child = spawnSync(path.join(REPO_ROOT, 'node_modules/.bin', binary), args, {
    cwd: folder,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  expect(child.error, binary).toBeUndefined();
  return { status: child.status, stdout: child.stdout };
}

function oxlintCodes(stdout: string): readonly unknown[] {
  const report: unknown = JSON.parse(stdout);
  const found = isRecord(report) ? report['diagnostics'] : undefined;
  expect(Array.isArray(found), stdout).toBe(true);
  const diagnostics: readonly unknown[] = Array.isArray(found) ? found : [];
  return diagnostics.map((entry) => (isRecord(entry) ? entry['code'] : undefined));
}

function rslintFiles(stdout: string): readonly unknown[] {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry) => (isRecord(entry) && entry['ruleName'] === FLAT_ID ? [entry] : []))
    .map((entry) => entry['filePath']);
}

function oxlintRulesOf(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  const found = isRecord(parsed) ? parsed['rules'] : undefined;
  return isRecord(found) ? found : {};
}

function secondEntryRules(name: (typeof USER_PRESETS)[number]): Readonly<Record<string, unknown>> {
  if (name === 'migrate-from-effect') return { [FLAT_ID]: VALUE };
  return { [NAMESPACE_ID]: name === 'strict' ? 'error' : 'warn', [FLAT_ID]: VALUE };
}

function flatEntries(name: (typeof USER_PRESETS)[number]): readonly FlatConfigEntry[] {
  return configs[name];
}

describe('DL-166 borrowed list and catalogue', () => {
  it('[DL-166] the borrowed recommended list carries the type import rule', () => {
    const entry = borrowed.recommended.find((rule) => rule.id === FLAT_ID);
    expect(entry?.level).toBe('error');
    expect(entry?.options).toStrictEqual([OPTIONS]);
    expect(entry?.note).toContain('import type');
    expect(borrowed.typed.some((rule) => rule.id === FLAT_ID)).toBe(false);
  });

  it('[DL-166] the catalogue has a built borrowed row for the rule', () => {
    expect(CATALOGUE.filter((row) => row.id === 'consistent-type-imports')).toHaveLength(1);
    const row = rowOf('consistent-type-imports');
    expect(row).toMatchObject({
      kind: 'borrowed',
      status: 'built',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      engine: 'L1',
      docRow: 'lint-and-tooling-plan §4.1',
    });
    expect(row?.presets).toStrictEqual(USER_PRESETS);
    expect(Object.keys(row?.messages ?? {})).toStrictEqual(['found']);
    const what = row?.messages['found']?.what ?? '';
    expect(what).toMatch(/type/i);
    expect(what).toMatch(/value/i);
    expect(what.trimEnd().endsWith('.')).toBe(false);
    expect(row?.messages['found']?.fix).toContain('import type');
  });
});

describe('DL-166 generated presets', () => {
  it('[DL-166] the user presets gain a second entry for TypeScript files, and only migrate-from-effect leaves out the namespace rule', () => {
    for (const name of USER_PRESETS) {
      const entries = flatEntries(name);
      expect(entries[0]?.files, name).toBeUndefined();
      expect(entries, name).toHaveLength(2);
      expect(entries[0]?.rules, name).toStrictEqual({
        ...presets[name],
        ...CORE_BORROWED[name],
        ...PRESET_OPTIONS[name],
      });
      const second = entries[1];
      expect(second?.name, name).toBe(`@better-effect/${name}/typescript`);
      expect(second?.files, name).toStrictEqual(TYPESCRIPT_FILES);
      expect(second?.plugins['@better-effect'], name).toBe(plugin);
      expect(second?.rules, name).toStrictEqual(secondEntryRules(name));
    }
    for (const name of [
      'recommended',
      'strict',
      'recommended-type-checked',
      'strict-type-checked',
      'adopt',
      'migrate-from-effect',
    ] as const) {
      const held = configs[name].some((entry) => NAMESPACE_ID in entry.rules);
      expect(held, name).toBe(name !== 'migrate-from-effect');
    }
  });

  it('[DL-166] the type-checked tiers carry the TypeScript entry of their base tier and adopt holds the rule at warn', () => {
    const tiers: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;
    for (const name of ['recommended-type-checked', 'strict-type-checked']) {
      const entries = tiers[name] ?? [];
      const typescript = entries.filter((entry) => entry.files !== undefined);
      expect(typescript.length, name).toBeGreaterThan(0);
      expect(typescript[0]?.rules, name).toStrictEqual({
        [NAMESPACE_ID]: name === 'strict-type-checked' ? 'error' : 'warn',
        [FLAT_ID]: VALUE,
      });
    }
    expect((tiers['adopt'] ?? [])[1]?.rules).toStrictEqual({
      [NAMESPACE_ID]: 'warn',
      [FLAT_ID]: ['warn', OPTIONS],
    });
    expect(tiers['typed']).toBeUndefined();
  });

  it('[TP-01] each type-checked tier gets a TypeScript-only entry with the two promise rules and the seven typed-error rules, and strict-type-checked adds the strict rules, no-unsafe-type-assertion and strict-boolean-expressions', () => {
    const tiers: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;
    for (const name of ['recommended-type-checked', 'strict-type-checked'] as const) {
      const entries = tiers[name] ?? [];
      expect(entries, name).toHaveLength(4);
      expect(entries[2]?.rules, name).toStrictEqual({ ...presets[name] });
      const own = entries[3];
      expect(own?.name, name).toBe(`@better-effect/${name}/typescript`);
      expect(own?.files, name).toStrictEqual(TYPESCRIPT_FILES);
      expect(own?.plugins['@better-effect'], name).toBe(plugin);
      expect(own?.rules, name).toStrictEqual({
        [FLOATING_ID]: FLOATING_VALUE,
        [MISUSED_ID]: 'error',
        ...TYPED_ERROR_RULES,
        [NAMING_ID]: ['error', ...NAMING_OPTIONS_OF_TYPED],
        ...(name === 'strict-type-checked'
          ? {
              ...STRICT_RULES,
              [ASSERTION_ID]: 'error',
              [STRICT_BOOLEAN_ID]: STRICT_BOOLEAN_VALUE,
            }
          : {}),
      });
    }
  });

  it('[TP-02] [regression] the own entry of each type-checked tier does not carry the type import rule', () => {
    const tiers: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;
    for (const name of ['recommended-type-checked', 'strict-type-checked'] as const) {
      const own = (tiers[name] ?? [])[3];
      expect(Object.keys(own?.rules ?? {}), name).not.toContain(FLAT_ID);
    }
  });

  it('[TP-03] [regression] recommended, strict and migrate-from-effect hold neither promise rule', () => {
    for (const name of USER_PRESETS) {
      const ruleIDs = Object.values(configs[name]).flatMap((entry) => Object.keys(entry.rules));
      expect(ruleIDs, name).not.toContain(FLOATING_ID);
      expect(ruleIDs, name).not.toContain(MISUSED_ID);
    }
  });

  it('[TP-04] the catalogue rows of both promise rules list only the type-checked tiers', () => {
    for (const id of ['no-floating-promises', 'no-misused-promises']) {
      expect(rowOf(id)).toMatchObject({
        needs: 'types',
        kind: 'borrowed',
        status: 'built',
        presets: ['recommended-type-checked', 'strict-type-checked'],
      });
    }
  });

  it('[TP-05] [regression] the oxlint render of every preset names neither promise rule', () => {
    for (const [name] of OXLINT_PRESETS) {
      const rules = oxlintRulesOf(renderOxlintPreset(name));
      expect(
        Object.keys(rules).some((key) => key.includes('no-floating-promises')),
        name,
      ).toBe(false);
      expect(
        Object.keys(rules).some((key) => key.includes('no-misused-promises')),
        name,
      ).toBe(false);
    }
  });

  it('[TP-06][regression] ESLint reports floating and misused promises in both type-checked tiers', () => {
    inScratch(
      {
        'a.ts': FLOATING_PROMISES,
        'valid.ts': VALID_PROMISES,
        'tsconfig.json': `${JSON.stringify(TSCONFIG)}\n`,
      },
      (folder) => {
        const linter = new Linter({ configType: 'flat', cwd: folder });
        for (const name of ['recommended-type-checked', 'strict-type-checked']) {
          const config = typeCheckedConfig(true, folder, name);
          const invalid = linter.verify(FLOATING_PROMISES, config, {
            filename: path.join(folder, 'a.ts'),
          });
          expect(
            invalid.map((message) => message.ruleId),
            name,
          ).toStrictEqual([FLOATING_ID, FLOATING_ID, MISUSED_ID]);
          expect(
            linter.verify(VALID_PROMISES, config, { filename: path.join(folder, 'valid.ts') }),
            name,
          ).toStrictEqual([]);
        }
      },
    );
  });

  it('[TP-07][regression] exceptional: type-checked tiers require type information', () => {
    inScratch({ 'a.ts': FLOATING_PROMISES }, (folder) => {
      const linter = new Linter({ configType: 'flat', cwd: folder });
      for (const name of ['recommended-type-checked', 'strict-type-checked']) {
        expect(() =>
          linter.verify(FLOATING_PROMISES, typeCheckedConfig(false, folder, name), {
            filename: path.join(folder, 'a.ts'),
          }),
        ).toThrow(/requires type information/);
      }
    });
  });

  it("[DL-166] the oxlint presets switch the rule on under oxlint's own id", () => {
    for (const [name, count] of OXLINT_PRESETS) {
      const shipped = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
      for (const text of [shipped, renderOxlintPreset(name)]) {
        const rules = oxlintRulesOf(text);
        expect(rules[OXLINT_ID], name).toStrictEqual(VALUE);
        const stray = Object.keys(rules).filter(
          (key) =>
            key.startsWith('@typescript-eslint/') ||
            (name === 'migrate-from-effect' && key.includes('no-namespace')),
        );
        expect(stray, name).toStrictEqual([]);
        expect(Object.keys(rules), name).toHaveLength(count);
      }
    }
  });
});

describe('DL-166 hosts', () => {
  it('[DL-166] ESLint reports and fixes a value import that is used only as a type', () => {
    const linter = new Linter({ configType: 'flat' });
    const options = { filename: 'a.ts' };
    const config = eslintConfig(true);
    expect(typeImportReports(linter.verify(TYPE_ONLY, config, options))).toHaveLength(1);
    expect(linter.verifyAndFix(TYPE_ONLY, config, options).output).toMatch(
      /^import type \{ Foo \} from '\.\/b\.ts';/,
    );
    for (const valid of [VALUE_USE, TYPED]) {
      expect(typeImportReports(linter.verify(valid, config, options)), valid).toStrictEqual([]);
    }
  });

  it('[DL-166] oxlint reports the same import with the shipped recommended preset', () => {
    inScratch(SOURCES, (folder) => {
      const args = ['-c', RECOMMENDED_JSON, '--format=json'];
      const invalid = runLinter('oxlint', [...args, 'a.ts'], folder);
      expect(oxlintCodes(invalid.stdout).filter((code) => code === OXLINT_CODE)).toHaveLength(1);
      expect(invalid.status).not.toBe(0);
      const valid = runLinter('oxlint', [...args, 'c.ts'], folder);
      expect(oxlintCodes(valid.stdout)).not.toContain(OXLINT_CODE);
    });
  });

  it('[DL-166] rslint reports the same import with the exported preset array', () => {
    const entry = pathToFileURL(path.join(PACKAGE_ROOT, 'src/lint.plugin.ts')).href;
    const files = {
      ...SOURCES,
      'tsconfig.json': `${JSON.stringify(TSCONFIG)}\n`,
      'rslint.config.mjs': [
        `import plugin from '${entry}';`,
        "export default [{ files: ['**/*.ts'], plugins: ['@typescript-eslint'] }, ...plugin.configs.recommended];",
        '',
      ].join('\n'),
    };
    inScratch(files, (folder) => {
      const run = runLinter('rslint', ['--format', 'jsonline', 'a.ts', 'c.ts'], folder);
      expect(rslintFiles(run.stdout), run.stdout).toStrictEqual(['a.ts']);
      expect(run.status).toBe(1);
    });
  });

  it('[DL-166] exceptional: ESLint without the typescript-eslint plugin names it, and JavaScript files stay usable', () => {
    const linter = new Linter({ configType: 'flat' });
    const config = eslintConfig(false);
    expect(() => linter.verify(TYPE_ONLY, config, { filename: 'a.ts' })).toThrow(
      /Could not find plugin "@typescript-eslint"/,
    );
    const inJavaScript = linter.verify(JS_EVAL, config, { filename: 'a.js' });
    expect(inJavaScript.map((message) => message.ruleId ?? message.message)).toStrictEqual([
      'no-eval',
    ]);
  });
});

describe('DL-166 package entry', () => {
  it('[DL-166] [regression] presets.ts exports the file filter', async () => {
    const entry: Readonly<Record<string, unknown>> = await import('../src/presets.ts');
    expect(Object.keys(entry)).toContain('BORROWED_TYPESCRIPT_FILES');
    expect(entry['BORROWED_TYPESCRIPT_FILES']).toStrictEqual(TYPESCRIPT_FILES);
  });
});

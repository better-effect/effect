/*
# Feature: user presets enforce type-only imports with consistent-type-imports (DL-166)

Issue #736, owner decision Q83 (DL-166; it reverses DL-90 and amends DL-136). The inferred helper types stay in the root entry of the core package, so a name that is used only as a type must come from an `import type` statement. Our own repository already enforces that. This feature gives the same rule to the users of the presets `recommended`, `strict` and `migrate-from-effect`. The rule is borrowed, not written by us (DL-85). There is no ledger row and no upstream behaviour behind these scenarios.

The two rule keys, both with the same value:

- flat configs (ESLint and rslint): `@typescript-eslint/consistent-type-imports`
- oxlint JSON presets: `typescript/consistent-type-imports`, oxlint's own id for its built-in rule
- value: level `error` with the options `{ prefer: 'type-imports', fixStyle: 'separate-type-imports' }`

What each host does with such a key, as measured while planning:

| Host and config | Result on a value import that is used only as a type |
|---|---|
| oxlint with its default plugins | reported; no plugin to install, the rule is built in |
| oxlint whose config sets an empty `plugins` list | silent, exit status 0 |
| rslint with `@typescript-eslint` named in `plugins` | reported |
| rslint without it | silent, no rule runs and nothing warns |
| ESLint with the typescript-eslint plugin registered for the file | reported and fixable |
| ESLint without that plugin for the file | config error that names the missing plugin |

In the flat configs the rule sits in a second entry that is limited to `.ts` files by the exported constant `BORROWED_TYPESCRIPT_FILES`. ESLint also lints `.js`, `.mjs` and `.cjs` files, where users usually register no typescript-eslint plugin, so a rule in the first entry (which has no file filter) would stop those users with a config error. A file filter in ESLint also adds the matched files to the run, so other TypeScript extensions are left for the user to add.

The lint parity script does not change: its ESLint and rslint host configs read only the first entry of a preset, and its oxlint host config sets an empty `plugins` list, so its findings stay as they are.

The existing specs, the lint parity script, the lint run of the command line package, the generated migration guide and api map, and the repository gates are verification steps, not scenarios.

```gherkin
@lint @DL-166 @Q83 @DL-85
Feature: user presets enforce type-only imports with consistent-type-imports (DL-166)

  Scenario: the borrowed recommended list carries the type import rule
    Given the borrowed lists
    Then borrowed.recommended holds "@typescript-eslint/consistent-type-imports" with the value above
    And its note is non-empty and names "import type"
    And its options equal those of the borrowed.repo entry with the same id
    And borrowed.typed does not hold it

  Scenario: the catalogue has a built borrowed row for the rule
    Given the catalogue
    Then there is a row "consistent-type-imports" with kind borrowed, status built, severity error, needs syntax, fix fix, engine L1
    And its presets are exactly recommended, strict and migrate-from-effect
    And its docRow is "lint-and-tooling-plan §4.1"
    And it has exactly one message "found" whose what says that a type is imported as a value, with no trailing full stop
    And whose fix names "import type"

  Scenario: the user presets and the repository preset gain a second entry for TypeScript files
    Given the flat configs recommended, strict and migrate-from-effect, and the repository config internal
    Then each has exactly two entries
    And the first entry holds the rules of the preset map plus the core borrowed rules: "no-empty" in all four, "no-eval" and "no-new-func" in recommended, strict and internal
    And the first entry has no file filter, so its rules keep applying to JavaScript files
    And the second entry is named "@better-effect/<preset>/typescript", is limited to ".ts" files and registers the plugin under "@better-effect"
    And its only rule is "@typescript-eslint/consistent-type-imports" with the value above
    And no flat config has the key "@typescript-eslint/no-namespace"

  Scenario: [regression] the typed preset gets no TypeScript entry
    Given the flat config typed
    Then it has one entry whose rules are the typed preset map
    And no rule key of it starts with "@typescript-eslint/"

  Scenario: the oxlint presets switch the rule on under oxlint's own id
    Given the rendered oxlint presets and the shipped files under presets/oxlint, recommended and migrate-from-effect
    Then each sets "typescript/consistent-type-imports" to the value above
    And none has a key that starts with "@typescript-eslint/" or names "no-namespace"
    And recommended has 51 rule entries and migrate-from-effect has 67

  Scenario: ESLint reports and fixes a value import that is used only as a type
    Given ESLint in memory with the typescript-eslint parser and plugin registered for ".ts" files, followed by the flat config recommended
    When a file imports a name with a plain import and uses it only as a type
    Then exactly one "@typescript-eslint/consistent-type-imports" report comes back
    And the fixed text starts with "import type"
    When a file uses its imported name as a value, or already uses "import type"
    Then no such report comes back

  Scenario: oxlint reports the same import with the shipped recommended preset
    Given a folder with a file that imports a type with a plain import and a file that uses "import type"
    When oxlint lints the first file with presets/oxlint/recommended.json as its config
    Then exactly one diagnostic has the code "typescript(consistent-type-imports)" and the exit status is not zero
    When oxlint lints the second file
    Then no diagnostic has that code

  Scenario: rslint reports the same import with the exported preset array
    Given a consumer folder whose rslint config names the "@typescript-eslint" plugin for ".ts" files and spreads the flat config recommended, with no rule of its own
    When rslint lints the file with the plain type import and the file with "import type"
    Then exactly one "@typescript-eslint/consistent-type-imports" line comes back, for the first file
    And the exit status is 1

  Scenario: exceptional: ESLint without the typescript-eslint plugin names it, and JavaScript files stay usable
    Given ESLint in memory with the flat config recommended and no typescript-eslint plugin registered
    When it lints a ".ts" file
    Then it fails with a message that names the plugin "@typescript-eslint"
    When it lints a ".js" file that calls "eval"
    Then it does not fail, and the only report comes from the rule "no-eval" of the first entry

  Scenario: the package entry exports the file filter
    Given the package entry of the lint package
    Then it exports "BORROWED_TYPESCRIPT_FILES", the list that holds the one pattern for ".ts" files
```

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import {
  borrowed,
  configs,
  plugin,
  presets,
  renderOxlintPreset,
  repoConfigs,
} from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';
import { isRecord } from '../src/kit/ast.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const RECOMMENDED_JSON = path.join(PACKAGE_ROOT, 'presets/oxlint/recommended.json');
const CHILD_TIMEOUT_MS = 30_000;

const FLAT_ID = '@typescript-eslint/consistent-type-imports';
const OXLINT_ID = 'typescript/consistent-type-imports';
const OXLINT_CODE = 'typescript(consistent-type-imports)';
const OPTIONS = { prefer: 'type-imports', fixStyle: 'separate-type-imports' };
const VALUE = ['error', OPTIONS];
const TYPESCRIPT_FILES = ['**/*.ts'];
const USER_PRESETS = ['recommended', 'strict', 'migrate-from-effect'] as const;
const OXLINT_PRESETS = [
  ['recommended', 51],
  ['migrate-from-effect', 67],
] as const;

const EMPTY_CATCH = ['error', { allowEmptyCatch: false }] as const;
const STRING_RUN = { 'no-eval': 'error', 'no-new-func': 'error' } as const;

/** Core borrowed rules that the first entry of each flat config holds next to the plugin rows. */
const CORE_BORROWED: Readonly<
  Record<(typeof USER_PRESETS)[number] | 'internal', Readonly<Record<string, RuleEntry>>>
> = {
  recommended: { 'no-empty': EMPTY_CATCH, ...STRING_RUN },
  strict: { 'no-empty': EMPTY_CATCH, ...STRING_RUN },
  'migrate-from-effect': { 'no-empty': EMPTY_CATCH },
  internal: { 'no-empty': EMPTY_CATCH, ...STRING_RUN },
};

const TYPE_ONLY = "import { Foo } from './b.ts';\nexport const x: Foo = 1;\n";
const TYPED = "import type { Foo } from './b.ts';\nexport const x: Foo = 1;\n";
const VALUE_USE = "import { Foo } from './b.ts';\nexport const x = new Foo();\n";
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

/** The user flat config on top of the typescript-eslint parser, with or without its plugin. */
function eslintConfig(withPlugin: boolean): Linter.Config[] {
  const host = {
    files: TYPESCRIPT_FILES,
    languageOptions: { parser: tseslint.parser },
    ...(withPlugin ? { plugins: { '@typescript-eslint': tseslint.plugin } } : {}),
  };
  return [host, ...configs.recommended] as unknown as Linter.Config[];
}

function typeImportReports(messages: readonly Linter.LintMessage[]): readonly Linter.LintMessage[] {
  return messages.filter((message) => message.ruleId === FLAT_ID);
}

/** Runs `use` in a new folder outside the repository that holds the given files, then removes it. */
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

/** Runs a linter binary of the repository inside a folder. */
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

/** Codes of the diagnostics in an oxlint JSON report. */
function oxlintCodes(stdout: string): readonly unknown[] {
  const report: unknown = JSON.parse(stdout);
  const found = isRecord(report) ? report['diagnostics'] : undefined;
  expect(Array.isArray(found), stdout).toBe(true);
  const diagnostics: readonly unknown[] = Array.isArray(found) ? found : [];
  return diagnostics.map((entry) => (isRecord(entry) ? entry['code'] : undefined));
}

/** Files of the type import lines in an rslint JSON-lines report. */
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

function flatEntries(name: (typeof USER_PRESETS)[number] | 'internal'): readonly FlatConfigEntry[] {
  return name === 'internal' ? repoConfigs.internal : configs[name];
}

describe('DL-166 borrowed list and catalogue', () => {
  // @DL-166 @DL-85
  it('[DL-166] the borrowed recommended list carries the type import rule', () => {
    const entry = borrowed.recommended.find((rule) => rule.id === FLAT_ID);
    expect(entry?.level).toBe('error');
    expect(entry?.options).toEqual([OPTIONS]);
    expect(entry?.note).toContain('import type');
    expect(entry?.options).toEqual(borrowed.repo.find((rule) => rule.id === FLAT_ID)?.options);
    expect(borrowed.typed.some((rule) => rule.id === FLAT_ID)).toBe(false);
  });

  // @DL-166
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
    expect(row?.presets).toEqual(USER_PRESETS);
    expect(Object.keys(row?.messages ?? {})).toEqual(['found']);
    const what = row?.messages['found']?.what ?? '';
    expect(what).toMatch(/type/i);
    expect(what).toMatch(/value/i);
    expect(what.trimEnd().endsWith('.')).toBe(false);
    expect(row?.messages['found']?.fix).toContain('import type');
  });
});

describe('DL-166 generated presets', () => {
  // @DL-166 @Q83
  it('[DL-166] the user presets and the repository preset gain a second entry for TypeScript files', () => {
    for (const name of [...USER_PRESETS, 'internal'] as const) {
      const entries = flatEntries(name);
      expect(entries[0]?.files, name).toBeUndefined();
      expect(entries, name).toHaveLength(2);
      expect(entries[0]?.rules, name).toEqual({ ...presets[name], ...CORE_BORROWED[name] });
      const second = entries[1];
      expect(second?.name, name).toBe(`@better-effect/${name}/typescript`);
      expect(second?.files, name).toEqual(TYPESCRIPT_FILES);
      expect(second?.plugins['@better-effect'], name).toBe(plugin);
      expect(second?.rules, name).toEqual({ [FLAT_ID]: VALUE });
    }
    for (const entry of [...Object.values(configs), repoConfigs.internal].flat()) {
      expect(Object.keys(entry.rules), entry.name).not.toContain('@typescript-eslint/no-namespace');
    }
  });

  // @DL-166
  it('[DL-166] [regression] the typed preset gets no TypeScript entry', () => {
    expect(configs.typed).toHaveLength(1);
    expect(configs.typed[0]?.rules).toEqual(presets.typed);
    const borrowedKeys = Object.keys(configs.typed[0]?.rules ?? {}).filter((key) =>
      key.startsWith('@typescript-eslint/'),
    );
    expect(borrowedKeys).toEqual([]);
  });

  // @DL-166
  it("[DL-166] the oxlint presets switch the rule on under oxlint's own id", () => {
    for (const [name, count] of OXLINT_PRESETS) {
      const shipped = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
      for (const text of [shipped, renderOxlintPreset(name)]) {
        const rules = oxlintRulesOf(text);
        expect(rules[OXLINT_ID], name).toEqual(VALUE);
        const stray = Object.keys(rules).filter(
          (key) => key.startsWith('@typescript-eslint/') || key.includes('no-namespace'),
        );
        expect(stray, name).toEqual([]);
        expect(Object.keys(rules), name).toHaveLength(count);
      }
    }
  });
});

describe('DL-166 hosts', () => {
  // @DL-166
  it('[DL-166] ESLint reports and fixes a value import that is used only as a type', () => {
    const linter = new Linter({ configType: 'flat' });
    const options = { filename: 'a.ts' };
    const config = eslintConfig(true);
    expect(typeImportReports(linter.verify(TYPE_ONLY, config, options))).toHaveLength(1);
    expect(linter.verifyAndFix(TYPE_ONLY, config, options).output).toMatch(
      /^import type \{ Foo \} from '\.\/b\.ts';/,
    );
    for (const valid of [VALUE_USE, TYPED]) {
      expect(typeImportReports(linter.verify(valid, config, options)), valid).toEqual([]);
    }
  });

  // @DL-166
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

  // @DL-166
  it('[DL-166] rslint reports the same import with the exported preset array', () => {
    const entry = pathToFileURL(path.join(PACKAGE_ROOT, 'src/index.ts')).href;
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
      expect(rslintFiles(run.stdout), run.stdout).toEqual(['a.ts']);
      expect(run.status).toBe(1);
    });
  });

  // @DL-166
  it('[DL-166] exceptional: ESLint without the typescript-eslint plugin names it, and JavaScript files stay usable', () => {
    const linter = new Linter({ configType: 'flat' });
    const config = eslintConfig(false);
    expect(() => linter.verify(TYPE_ONLY, config, { filename: 'a.ts' })).toThrow(
      /Could not find plugin "@typescript-eslint"/,
    );
    const inJavaScript = linter.verify(JS_EVAL, config, { filename: 'a.js' });
    expect(inJavaScript.map((message) => message.ruleId ?? message.message)).toEqual(['no-eval']);
  });
});

describe('DL-166 package entry', () => {
  // @DL-166
  it('[DL-166] the package entry exports the file filter', async () => {
    const entry: Readonly<Record<string, unknown>> = await import('../src/index.ts');
    expect(Object.keys(entry)).toContain('BORROWED_TYPESCRIPT_FILES');
    expect(entry['BORROWED_TYPESCRIPT_FILES']).toEqual(TYPESCRIPT_FILES);
  });
});

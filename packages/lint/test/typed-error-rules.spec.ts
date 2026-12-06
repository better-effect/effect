import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import { borrowed, configs, renderOxlintPreset } from '../src/presets.ts';
import type { FlatConfigEntry, RuleEntry } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const CHILD_TIMEOUT_MS = 90_000;
const TYPED_TIER = 'typed';
const PREFIX = '@typescript-eslint/';
const OTHER_TIERS: readonly string[] = ['recommended', 'strict', 'migrate-from-effect'];
const OXLINT_PRESET_FILES = ['recommended', 'migrate-from-effect'] as const;
const PROMISE_RULES: readonly string[] = [
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-misused-promises',
];

const SEVEN: readonly (readonly [string, readonly unknown[]])[] = [
  ['await-thenable', []],
  ['return-await', ['error-handling-correctness-only']],
  ['only-throw-error', []],
  ['prefer-promise-reject-errors', []],
  ['use-unknown-in-catch-callback-variable', []],
  ['switch-exhaustiveness-check', [{ requireDefaultForNonUnion: false }]],
  ['no-implied-eval', []],
];
const SEVEN_IDS = SEVEN.map(([name]) => `${PREFIX}${name}`);

const VIOLATIONS: Readonly<Record<string, string>> = {
  'await-op.ts':
    'declare const someOp: () => string;\n\nexport async function run(): Promise<void> {\n  await someOp;\n}\n',
  'return-await.ts':
    'export async function load(): Promise<number> {\n  try {\n    return Promise.resolve(1);\n  } catch {\n    return 0;\n  }\n}\n',
  'only-throw-error.ts': "export function broken(): never {\n  throw 'broken';\n}\n",
  'reject-error.ts': "export const rejected = Promise.reject('broken');\n",
  'catch-unknown.ts': 'export const handled = Promise.resolve(1).catch((error) => error);\n',
  'switch-union.ts':
    "type Kind = 'a' | 'b';\n\nexport function size(kind: Kind): number {\n  switch (kind) {\n    case 'a':\n      return 1;\n  }\n  return 0;\n}\n",
  'implied-eval.ts': "export const timer = setTimeout('work()', 1);\n",
};
const EXPECTED: readonly (readonly [string, string, number, number])[] = [
  ['await-thenable', 'await-op.ts', 4, 3],
  ['return-await', 'return-await.ts', 3, 12],
  ['only-throw-error', 'only-throw-error.ts', 2, 9],
  ['prefer-promise-reject-errors', 'reject-error.ts', 1, 25],
  ['use-unknown-in-catch-callback-variable', 'catch-unknown.ts', 1, 50],
  ['switch-exhaustiveness-check', 'switch-union.ts', 4, 11],
  ['no-implied-eval', 'implied-eval.ts', 1, 33],
];
const CLEAN = [
  "type Kind = 'a' | 'b';",
  '',
  'export async function load(): Promise<number> {',
  '  try {',
  '    return await Promise.resolve(1);',
  '  } catch {',
  '    return 0;',
  '  }',
  '}',
  '',
  "export function problem(): never {\n  throw new Error('problem');\n}",
  '',
  "export const rejected = Promise.reject(new Error('rejected'));",
  'export const handled = Promise.resolve(1).catch((error: unknown) => error);',
  'export const timer = setTimeout(() => undefined, 1);',
  '',
  'export function size(kind: Kind): number {',
  '  switch (kind) {',
  "    case 'a':",
  '      return 1;',
  "    case 'b':",
  '      return 2;',
  '    default:',
  '      return kind satisfies never;',
  '  }',
  '}',
  '',
  'export async function waits(): Promise<void> {',
  '  await Promise.resolve();',
  '}',
  '',
].join('\n');
const PLAIN_RETURN =
  'export async function plain(): Promise<number> {\n  return Promise.resolve(1);\n}\n';
const TSCONFIG = {
  compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
  include: ['src/**/*.ts'],
};

type Found = readonly (readonly [string, string, number, number])[];
type EntryMap = Readonly<Record<string, readonly FlatConfigEntry[] | undefined>>;

const tierMap: EntryMap = configs;
const lists: Readonly<Record<string, readonly { readonly id: string }[] | undefined>> = {
  ...borrowed,
};

function typescriptRules(tier: string): Readonly<Record<string, RuleEntry>> {
  const entries = (tierMap[tier] ?? []).filter((entry) => entry.files !== undefined);
  return entries.at(-1)?.rules ?? {};
}

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-lint-typed-errors-')));
  try {
    mkdirSync(path.join(folder, 'src'));
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, 'src', name), text);
    }
    writeFileSync(path.join(folder, 'tsconfig.json'), `${JSON.stringify(TSCONFIG)}\n`);
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function sevenOnly(found: Found): Found {
  return found.filter(([rule]) => SEVEN_IDS.includes(`${PREFIX}${rule}`));
}

function eslintFound(files: Readonly<Record<string, string>>): Found {
  return inScratch(files, (folder) => {
    const linter = new Linter({ configType: 'flat', cwd: folder });
    const host = {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { projectService: true, tsconfigRootDir: folder },
      },
      plugins: { '@typescript-eslint': tseslint.plugin },
      rules: typescriptRules(TYPED_TIER),
    };
    return Object.entries(files).flatMap(([name, text]) =>
      linter
        .verify(text, [host] as unknown as Linter.Config[], {
          filename: path.join(folder, 'src', name),
        })
        .flatMap((message): Found => {
          const rule = message.ruleId?.replace(PREFIX, '');
          return rule === undefined ? [] : [[rule, name, message.line, message.column]];
        }),
    );
  });
}

function rslintFound(files: Readonly<Record<string, string>>): Found {
  return inScratch(files, (folder) => {
    const config = [
      {
        files: ['**/*.ts'],
        languageOptions: { parserOptions: { projectService: true } },
        plugins: ['@typescript-eslint'],
        rules: typescriptRules(TYPED_TIER),
      },
    ];
    writeFileSync(
      path.join(folder, 'rslint.config.mjs'),
      `export default ${JSON.stringify(config)};\n`,
    );
    const child = spawnSync(
      path.join(REPO_ROOT, 'node_modules/.bin/rslint'),
      ['--format', 'jsonline', 'src'],
      { cwd: folder, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS },
    );
    expect(child.error, 'rslint').toBeUndefined();
    return child.stdout
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line): unknown => JSON.parse(line))
      .flatMap((entry): Found => {
        if (!isRecord(entry)) return [];
        const range = entry['range'];
        const start = isRecord(range) ? range['start'] : undefined;
        const rule = entry['ruleName'];
        const file = entry['filePath'];
        const line = isRecord(start) ? start['line'] : undefined;
        const column = isRecord(start) ? start['column'] : undefined;
        return typeof rule === 'string' &&
          typeof file === 'string' &&
          typeof line === 'number' &&
          typeof column === 'number'
          ? [[rule.replace(PREFIX, ''), path.basename(file), line, column]]
          : [];
      });
  });
}

function sorted(found: Found): Found {
  return [...found].sort((left, right) => left[1].localeCompare(right[1]));
}

function expectedSorted(): Found {
  return sorted(EXPECTED);
}

describe('typed error rules', () => {
  it('[TE-01] borrowed.typed lists the seven rules with their levels, options and a note that gives the library reason', () => {
    const typed = borrowed.typed;
    for (const [name, options] of SEVEN) {
      const entry = typed.find((rule) => rule.id === `${PREFIX}${name}`);
      expect(entry?.level, name).toBe('error');
      expect(entry?.options, name).toEqual(options);
      expect((entry?.note ?? '').length, name).toBeGreaterThan(20);
    }
    const awaitThenable = typed.find((rule) => rule.id === `${PREFIX}await-thenable`);
    expect(awaitThenable?.note).toContain('use');
  });

  it('[TE-02] the typed tier enables the seven rules with exact options in its TypeScript-only entry', () => {
    const rules = typescriptRules(TYPED_TIER);
    for (const [name, options] of SEVEN) {
      const expected = options.length === 0 ? 'error' : ['error', ...options];
      expect(rules[`${PREFIX}${name}`], name).toEqual(expected);
    }
    const keys = Object.keys(rules);
    expect(keys.slice(-SEVEN_IDS.length)).toEqual(SEVEN_IDS);
    for (const id of PROMISE_RULES) {
      expect(keys.indexOf(id), id).toBeLessThan(keys.indexOf(SEVEN_IDS[0] ?? ''));
    }
  });

  it('[TE-03][regression] recommended, strict, migrate-from-effect and both oxlint JSON presets name none of them', () => {
    for (const tier of OTHER_TIERS) {
      const keys = (tierMap[tier] ?? []).flatMap((entry) => Object.keys(entry.rules));
      for (const id of SEVEN_IDS) expect(keys, `${tier}: ${id}`).not.toContain(id);
    }
    for (const name of OXLINT_PRESET_FILES) {
      const shipped = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
      for (const [rule] of SEVEN) {
        expect(shipped, `${name}: ${rule}`).not.toContain(rule);
        expect(renderOxlintPreset(name), `${name}: ${rule}`).not.toContain(rule);
      }
    }
  });

  it('[TE-04] the seven rows are built borrowed type-aware rows listed in the typed tier only', () => {
    for (const [name] of SEVEN) {
      expect(rowOf(name), name).toMatchObject({
        kind: 'borrowed',
        status: 'built',
        severity: 'error',
        needs: 'types',
        engine: 'L2',
        presets: [TYPED_TIER],
      });
    }
  });

  it('[TE-05] rslint reports six violating sources and passes the clean one', () => {
    const found = sevenOnly(rslintFound({ ...VIOLATIONS, 'clean.ts': CLEAN }));
    expect(sorted(found)).toEqual(expectedSorted());
  });

  it('[TE-06] ESLint reports the same six at the same positions', () => {
    const found = sevenOnly(eslintFound({ ...VIOLATIONS, 'clean.ts': CLEAN }));
    expect(sorted(found)).toEqual(expectedSorted());
  });

  it('[TE-07][regression] return-await outside a try block is accepted (valid)', () => {
    expect(sevenOnly(eslintFound({ 'plain.ts': PLAIN_RETURN }))).toEqual([]);
    expect(sevenOnly(rslintFound({ 'plain.ts': PLAIN_RETURN }))).toEqual([]);
  });

  it('[TE-08][regression] an await of a real promise and a switch with default satisfies never are accepted (valid)', () => {
    expect(CLEAN).toContain('await Promise.resolve()');
    expect(CLEAN).toContain('default:');
    expect(sevenOnly(eslintFound({ 'clean.ts': CLEAN }))).toEqual([]);
  });

  it('[TE-09] each of the seven ids has exactly one entry in borrowed.typed (invalid: a duplicate would fail)', () => {
    const ids = (lists['typed'] ?? []).map((rule) => rule.id);
    for (const id of SEVEN_IDS) {
      expect(
        ids.filter((candidate) => candidate === id),
        id,
      ).toHaveLength(1);
    }
  });
});

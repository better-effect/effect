import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import { repoConfigs } from '../src/internal/index.ts';
import { isRecord } from '../src/kit/ast.ts';
import { borrowed, configs, renderOxlintPreset } from '../src/presets.ts';
import type { BorrowedRule, FlatConfigEntry, RuleEntry } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const CHILD_TIMEOUT_MS = 60_000;
const RULE = 'no-unsafe-type-assertion';
const RULE_ID = `@typescript-eslint/${RULE}`;
const OXLINT_PRESET_FILES = ['recommended', 'migrate-from-effect'] as const;
const OTHER_TIERS: readonly string[] = [
  'recommended-type-checked',
  'strict',
  'recommended',
  'migrate-from-effect',
  'adopt',
];

const NARROWING = 'declare const input: unknown;\n\nexport const name = input as string;\n';
const FROM_ANY = 'declare const loose: any;\n\nexport const text = loose as string;\n';
const CLEAN = [
  'declare const input: string;',
  '',
  'export const widened = input as unknown;',
  "export const literal = 'a' as const;",
  'export const checked = input satisfies string;',
  '',
].join('\n');
const TSCONFIG = {
  compilerOptions: { strict: true, module: 'nodenext', noEmit: true },
  include: ['src/**/*.ts'],
};

type EntryMap = Readonly<Record<string, readonly FlatConfigEntry[] | undefined>>;
type ListMap = Readonly<Record<string, readonly BorrowedRule[] | undefined>>;

interface Position {
  readonly line: unknown;
  readonly column: unknown;
}

const configMap: EntryMap = configs;
const lists: ListMap = { ...borrowed };
const AT_ASSERTION: readonly Position[] = [{ line: 3, column: 21 }];

function typescriptRules(tier: string): Readonly<Record<string, RuleEntry>> {
  const entries = (configMap[tier] ?? []).filter((entry) => entry.files !== undefined);
  return entries.at(-1)?.rules ?? {};
}

function inScratch<T>(source: string, use: (folder: string, file: string) => T): T {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'be-lint-type-assertion-')));
  try {
    mkdirSync(path.join(folder, 'src'));
    writeFileSync(path.join(folder, 'src/a.ts'), source);
    writeFileSync(path.join(folder, 'tsconfig.json'), `${JSON.stringify(TSCONFIG)}\n`);
    return use(folder, path.join(folder, 'src/a.ts'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function eslintFound(source: string, tier: string): readonly Position[] {
  return inScratch(source, (folder, file) => {
    const linter = new Linter({ configType: 'flat', cwd: folder });
    const host = {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { projectService: true, tsconfigRootDir: folder },
      },
      plugins: { '@typescript-eslint': tseslint.plugin },
      rules: typescriptRules(tier),
    };
    const messages = linter.verify(source, [host] as unknown as Linter.Config[], {
      filename: file,
    });
    return messages
      .filter((message) => message.ruleId === RULE_ID)
      .map((message) => ({ line: message.line, column: message.column }));
  });
}

function rslintFound(source: string, tier: string): readonly Position[] {
  return inScratch(source, (folder) => {
    const config = [
      {
        files: ['**/*.ts'],
        languageOptions: { parserOptions: { projectService: true } },
        plugins: ['@typescript-eslint'],
        rules: typescriptRules(tier),
      },
    ];
    writeFileSync(
      path.join(folder, 'rslint.config.mjs'),
      `export default ${JSON.stringify(config)};\n`,
    );
    const child = spawnSync(
      path.join(REPO_ROOT, 'node_modules/.bin/rslint'),
      ['--format', 'jsonline', 'src/a.ts'],
      { cwd: folder, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS },
    );
    expect(child.error, 'rslint').toBeUndefined();
    return child.stdout
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line): unknown => JSON.parse(line))
      .flatMap((entry) => {
        if (!isRecord(entry) || entry['ruleName'] !== RULE_ID) return [];
        const range = entry['range'];
        const start = isRecord(range) ? range['start'] : undefined;
        return [
          {
            line: isRecord(start) ? start['line'] : undefined,
            column: isRecord(start) ? start['column'] : undefined,
          },
        ];
      });
  });
}

function oxlintText(name: (typeof OXLINT_PRESET_FILES)[number]): string {
  return readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
}

describe('strict-type-checked no-unsafe-type-assertion', () => {
  it('[UA-01] borrowed.strict holds no-unsafe-type-assertion at error with a note that names decode, and the two lists that changed-lint reads do not', () => {
    const entry = (lists['strict'] ?? []).find((rule) => rule.id === RULE_ID);
    expect(entry?.level).toBe('error');
    expect(entry?.options).toEqual([]);
    expect(entry?.note).toContain('decode');
    for (const name of ['recommended', 'typed']) {
      expect(
        (lists[name] ?? []).map((rule) => rule.id),
        name,
      ).not.toContain(RULE_ID);
    }
  });

  it('[UA-02] strict-type-checked enables it in its TypeScript-only entry; recommended-type-checked, strict, recommended, migrate-from-effect, adopt and internal do not', () => {
    expect(typescriptRules('strict-type-checked')[RULE_ID]).toBe('error');
    for (const name of OTHER_TIERS) {
      const keys = (configMap[name] ?? []).flatMap((entry) => Object.keys(entry.rules));
      expect(keys, name).not.toContain(RULE_ID);
    }
    for (const host of ['eslint', 'rslint'] as const) {
      const internal = repoConfigs[host].flatMap((entry) => Object.keys(entry.rules));
      expect(internal, host).not.toContain(RULE_ID);
    }
  });

  it('[UA-03] the row is a built borrowed type-aware row listed in strict-type-checked only', () => {
    expect(rowOf(RULE)).toMatchObject({
      kind: 'borrowed',
      status: 'built',
      severity: 'error',
      needs: 'types',
      engine: 'L2',
      presets: ['strict-type-checked'],
    });
  });

  it('[UA-04] rslint reports a narrowing assertion with strict-type-checked and not with recommended-type-checked', () => {
    expect(rslintFound(NARROWING, 'strict-type-checked')).toEqual(AT_ASSERTION);
    expect(rslintFound(NARROWING, 'recommended-type-checked')).toEqual([]);
  });

  it('[UA-05] ESLint reports it at the same position and not with strict', () => {
    expect(eslintFound(NARROWING, 'strict-type-checked')).toEqual(AT_ASSERTION);
    expect(eslintFound(NARROWING, 'strict')).toEqual([]);
  });

  it('[UA-06][regression] widening, as const and satisfies are accepted (valid)', () => {
    expect(eslintFound(CLEAN, 'strict-type-checked')).toEqual([]);
    expect(rslintFound(CLEAN, 'strict-type-checked')).toEqual([]);
  });

  it('[UA-07][regression] the oxlint JSON presets name nothing of it', () => {
    for (const name of OXLINT_PRESET_FILES) {
      expect(oxlintText(name), name).not.toContain(RULE);
      expect(renderOxlintPreset(name), name).not.toContain(RULE);
    }
  });

  it('[UA-08] an assertion from any is reported (invalid input of the typed host)', () => {
    expect(eslintFound(FROM_ANY, 'strict-type-checked')).toEqual(AT_ASSERTION);
    expect(rslintFound(FROM_ANY, 'strict-type-checked')).toEqual(AT_ASSERTION);
  });

  it('[UA-09][regression] the rule is not an entry of borrowed.recommended or borrowed.typed (exceptional: guards the changed-lint coupling)', () => {
    for (const list of [borrowed.recommended, borrowed.typed]) {
      expect(list.map((rule) => rule.id)).not.toContain(RULE_ID);
    }
  });
});

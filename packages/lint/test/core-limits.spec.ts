import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import type { PresetName } from '../src/catalogue/row-types.ts';
import { isRecord } from '../src/kit/ast.ts';
import { configs, plugin, renderOxlintPreset } from '../src/presets.ts';
import type { RuleEntry } from '../src/presets.ts';

const ENTRY = '../src/lint.plugin.ts';
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const SHIPPED_PRESET = path.join(PACKAGE_ROOT, 'presets/oxlint/recommended.json');
const CHILD_TIMEOUT_MS = 30_000;
const WARNING = 1;
const FAILURE = 2;
const LIMIT_IDS: readonly string[] = ['complexity', 'max-depth', 'max-lines-per-function'];
const SINK = 'declare function sink(value: number): void;';

const limitsAt = (
  level: 'warn' | 'error',
  complexity: unknown,
  depth: unknown,
  lines: unknown,
): Readonly<Record<string, unknown>> => ({
  complexity: [level, complexity],
  'max-depth': [level, depth],
  'max-lines-per-function': [level, { max: lines, skipBlankLines: true, skipComments: true }],
});

const RECOMMENDED = limitsAt('warn', 15, 4, 600);
const STRICT = limitsAt('error', 10, 3, 400);
const ADOPT = limitsAt('warn', 10, 3, 400);

const branches = (complexity: number): string =>
  [
    SINK,
    'export function branches(value: number): void {',
    ...Array.from(
      { length: complexity - 1 },
      (_, index) => `  if (value === ${String(index)}) sink(${String(index)});`,
    ),
    '}',
    '',
  ].join('\n');

const nested = (depth: number): string =>
  [
    SINK,
    'export function nested(value: number): void {',
    ...Array.from({ length: depth }, () => 'if (value > 0) {'),
    'sink(value);',
    ...Array.from({ length: depth }, () => '}'),
    '}',
    '',
  ].join('\n');

const long = (codeLines: number): string =>
  [
    SINK,
    'export function long(): void {',
    '',
    '// a comment line',
    '',
    ...Array.from({ length: codeLines - 2 }, () => '  sink(1);'),
    '}',
    '',
  ].join('\n');

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

function onlyLimits(rules: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return Object.fromEntries(Object.entries(rules).filter(([id]) => LIMIT_IDS.includes(id)));
}

function presetLimits(name: PresetName): Readonly<Record<string, unknown>> {
  const rules: Readonly<Record<string, RuleEntry>> = Object.fromEntries(
    configs[name].flatMap((entry) => Object.entries(entry.rules)),
  );
  return onlyLimits(rules);
}

function oxlintLimits(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  const rules = isRecord(parsed) ? parsed['rules'] : undefined;
  expect(isRecord(rules), text).toBe(true);
  return onlyLimits(isRecord(rules) ? rules : {});
}

function eslintFound(
  name: 'recommended' | 'strict',
  source: string,
  filename = 'sample.ts',
): readonly (readonly [string | null, number])[] {
  const host = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
  };
  const all: readonly unknown[] = [host, ...configs[name]];
  const linter = new Linter({ configType: 'flat' });
  return linter
    .verify(source, all.filter(isLinterConfig), { filename })
    .filter((message) => message.fatal === true || LIMIT_IDS.includes(message.ruleId ?? ''))
    .map((message) => [message.ruleId, message.severity] as const);
}

function oxlintFound(
  samples: Readonly<Record<string, string>>,
): Readonly<Record<string, readonly string[]>> {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-core-limits-'));
  try {
    for (const [name, text] of Object.entries(samples)) {
      writeFileSync(path.join(folder, `${name}.ts`), text);
    }
    const child = spawnSync(
      path.join(REPO_ROOT, 'node_modules/.bin/oxlint'),
      ['-c', SHIPPED_PRESET, '--format=json', '.'],
      { cwd: folder, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS },
    );
    expect(child.error).toBeUndefined();
    return limitDiagnostics(child.stdout, Object.keys(samples));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function limitDiagnostics(
  stdout: string,
  names: readonly string[],
): Readonly<Record<string, readonly string[]>> {
  const parsed: unknown = JSON.parse(stdout);
  const found = isRecord(parsed) ? parsed['diagnostics'] : undefined;
  expect(Array.isArray(found), stdout).toBe(true);
  const diagnostics: readonly unknown[] = Array.isArray(found) ? found : [];
  const codes = LIMIT_IDS.map((id) => `eslint(${id})`);
  return Object.fromEntries(
    names.map((name) => [
      name,
      diagnostics.flatMap((entry) => {
        if (!isRecord(entry) || path.basename(String(entry['filename'])) !== `${name}.ts`)
          return [];
        const code = String(entry['code']);
        return codes.includes(code) ? [`${code} ${String(entry['severity'])}`] : [];
      }),
    ]),
  );
}

async function loadConstants(): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(ENTRY);
  const entries = isRecord(loaded) ? Object.entries(loaded) : [];
  return Object.fromEntries(entries.filter(([name]) => name.startsWith('DEFAULT_')));
}

describe('core limit rules in the user presets', () => {
  it('[CLIM-01] recommended and recommended-type-checked warn at 15, 4 and 600', () => {
    expect(presetLimits('recommended')).toStrictEqual(RECOMMENDED);
    expect(presetLimits('recommended-type-checked')).toStrictEqual(RECOMMENDED);
  });

  it('[CLIM-02] strict and strict-type-checked report errors at 10, 3 and 400', () => {
    expect(presetLimits('strict')).toStrictEqual(STRICT);
    expect(presetLimits('strict-type-checked')).toStrictEqual(STRICT);
  });

  it('[CLIM-03] [regression] migrate-from-effect holds no limit rule in either host', () => {
    expect(presetLimits('migrate-from-effect')).toStrictEqual({});
    const file = path.join(PACKAGE_ROOT, 'presets/oxlint/migrate-from-effect.json');
    expect(oxlintLimits(readFileSync(file, 'utf8'))).toStrictEqual({});
  });

  it('[CLIM-04] the shipped recommended oxlint preset holds the three rendered entries', () => {
    const rendered = oxlintLimits(renderOxlintPreset('recommended'));
    expect(rendered).toStrictEqual(RECOMMENDED);
    expect(oxlintLimits(readFileSync(SHIPPED_PRESET, 'utf8'))).toStrictEqual(rendered);
  });

  it('[CLIM-05] the entry exports the six defaults and the presets hold the same values', async () => {
    const defaults = await loadConstants();
    expect(defaults).toStrictEqual({
      DEFAULT_RECOMMENDED_COMPLEXITY: 15,
      DEFAULT_RECOMMENDED_MAX_DEPTH: 4,
      DEFAULT_RECOMMENDED_MAX_LINES_PER_FUNCTION: 600,
      DEFAULT_STRICT_COMPLEXITY: 10,
      DEFAULT_STRICT_MAX_DEPTH: 3,
      DEFAULT_STRICT_MAX_LINES_PER_FUNCTION: 400,
    });
    expect(presetLimits('recommended')).toStrictEqual(
      limitsAt(
        'warn',
        defaults['DEFAULT_RECOMMENDED_COMPLEXITY'],
        defaults['DEFAULT_RECOMMENDED_MAX_DEPTH'],
        defaults['DEFAULT_RECOMMENDED_MAX_LINES_PER_FUNCTION'],
      ),
    );
    expect(presetLimits('strict')).toStrictEqual(
      limitsAt(
        'error',
        defaults['DEFAULT_STRICT_COMPLEXITY'],
        defaults['DEFAULT_STRICT_MAX_DEPTH'],
        defaults['DEFAULT_STRICT_MAX_LINES_PER_FUNCTION'],
      ),
    );
  });

  it('[CLIM-06] ESLint with recommended warns one step over each limit and not at the limit', () => {
    expect(eslintFound('recommended', branches(16))).toStrictEqual([['complexity', WARNING]]);
    expect(eslintFound('recommended', nested(5))).toStrictEqual([['max-depth', WARNING]]);
    expect(eslintFound('recommended', long(601))).toStrictEqual([
      ['max-lines-per-function', WARNING],
    ]);
    expect(eslintFound('recommended', branches(15))).toStrictEqual([]);
    expect(eslintFound('recommended', nested(4))).toStrictEqual([]);
    expect(eslintFound('recommended', long(600))).toStrictEqual([]);
  });

  it('[CLIM-07] ESLint with strict fails one step over each limit and not at the limit', () => {
    expect(eslintFound('strict', branches(11))).toStrictEqual([['complexity', FAILURE]]);
    expect(eslintFound('strict', nested(4))).toStrictEqual([['max-depth', FAILURE]]);
    expect(eslintFound('strict', long(401))).toStrictEqual([['max-lines-per-function', FAILURE]]);
    expect(eslintFound('strict', branches(10))).toStrictEqual([]);
    expect(eslintFound('strict', nested(3))).toStrictEqual([]);
    expect(eslintFound('strict', long(400))).toStrictEqual([]);
  });

  it('[CLIM-08] adopt warns at the strict values 10, 3 and 400', () => {
    expect(presetLimits('adopt')).toStrictEqual(ADOPT);
  });

  it('[CLIM-09] a long function in a test file is reported and the limit entry has no file filter', () => {
    expect(eslintFound('recommended', long(601), 'sample.spec.ts')).toStrictEqual([
      ['max-lines-per-function', WARNING],
    ]);
    expect(eslintFound('strict', long(401), 'sample.spec.ts')).toStrictEqual([
      ['max-lines-per-function', FAILURE],
    ]);
    for (const name of ['recommended', 'strict'] as const) {
      const holders = configs[name].filter(
        (entry) => Object.keys(onlyLimits(entry.rules)).length > 0,
      );
      expect(holders, name).toHaveLength(1);
      const keys = holders.flatMap((entry) => Object.keys(entry));
      expect(keys, name).not.toContain('files');
      expect(keys, name).not.toContain('ignores');
    }
  });

  it('[CLIM-10] each limit rule matches its full note and catalogue fix', () => {
    const expectations = [
      {
        id: 'complexity',
        note: 'Too many branches in one function: move a group of branches into a named helper, return early, or use a lookup table.',
        fix: 'Move a group of branches into a named helper function, as in `const kind = kindOf(input)`',
      },
      {
        id: 'max-depth',
        note: 'Blocks are nested too deeply: return early, or move the inner block into a named function.',
        fix: 'Return early to remove a level of nesting, as in `if (!ready) return;`',
      },
      {
        id: 'max-lines-per-function',
        note: 'The function is too long to read at a glance: extract named steps into functions of their own.',
        fix: 'Extract named steps into functions of their own, as in `const parsed = parseInput(input)`',
      },
    ] as const;
    for (const { id, note, fix } of expectations) {
      const actualNote = plugin.borrowed.recommended.find((rule) => rule.id === id)?.note ?? '';
      expect(actualNote, `${id} note`).toBe(note);
      const messages = Object.values(rowOf(id)?.messages ?? {});
      expect(messages, `${id} catalogue messages`).toHaveLength(1);
      expect(messages[0]?.fix, `${id} catalogue fix`).toBe(fix);
    }
  });

  it('[CLIM-11] oxlint with the shipped recommended preset warns on the three rules', () => {
    const found = oxlintFound({
      complexity16: branches(16),
      complexity15: branches(15),
      depth5: nested(5),
      depth4: nested(4),
      lines601: long(601),
      lines600: long(600),
    });
    expect(found).toStrictEqual({
      complexity16: ['eslint(complexity) warning'],
      complexity15: [],
      depth5: ['eslint(max-depth) warning'],
      depth4: [],
      lines601: ['eslint(max-lines-per-function) warning'],
      lines600: [],
    });
  });

  it('[CLIM-12] [regression] plugin.borrowed has exactly the keys recommended, typed and unicorn', () => {
    expect(Object.keys(plugin.borrowed)).toStrictEqual(['recommended', 'typed', 'unicorn']);
  });
});

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { NO_PUBLIC_EXPORTS } from '../changed-lint-public.ts';
import type { PublicExports } from '../changed-lint-public.ts';
import {
  REPO_ROWS,
  RULE_HINTS,
  TYPE_ASSERTION_RULE,
  fullSet,
  promiseAsyncSet,
} from '../changed-lint-rules.ts';
import type { RuleSources } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const GENERATOR_ENTRY = path.join(ROOT, 'packages/lint/src/repo/rule-blocks.ts');
const ERROR = 2;
const OFF = 0;
const OURS = '@better-effect';
const TYPESCRIPT = '@typescript-eslint';
const BORDER_DIRS: readonly string[] = ['packages/kernel', 'tools/scripts/airlocks'];
const CORE_FILE = 'packages/core/src/a.ts';
const CLI_FILE = 'packages/cli/src/a.ts';
const KERNEL_FILE = 'packages/kernel/src/a.ts';
const KERNEL_SPEC = 'packages/kernel/test/a.spec.ts';
const SPEC_FILE = 'packages/core/test/a.spec.ts';
const TOOL_FILE = 'tools/scripts/a.ts';
const PROMISE_ASYNC = `${TYPESCRIPT}/promise-function-async`;
const ASYNC_CHECKED: readonly string[] = [CORE_FILE, SPEC_FILE, TOOL_FILE, KERNEL_FILE];
const SYNC_CONTRACTS: readonly string[] = [
  'packages/kernel/src/fake-clock.ts',
  'packages/kernel/src/internal/invoke.ts',
  'packages/kernel/test/fake-clock.spec.ts',
  'packages/test/test/fake-clock.spec.ts',
  'packages/core/test/transform.spec.ts',
  'packages/test/test/support/async.ts',
];
const TOOL_SPEC_FILE = 'tools/scripts/test/a.spec.ts';
const SRC: readonly string[] = ['packages/*/src/**/*.ts'];
const KERNEL: readonly string[] = ['packages/kernel/**'];
const CLI: readonly string[] = ['packages/cli/**'];
const TOOL_SCRIPTS: readonly string[] = ['tools/scripts/**/*.ts'];
const TOOL_TESTS: readonly string[] = ['tools/scripts/test/**'];
const STRICT_BOOLEAN_NAME = 'strict-boolean-expressions';
const STRICT_BOOLEAN = `${TYPESCRIPT}/${STRICT_BOOLEAN_NAME}`;
const STRICT_BOOLEAN_OPTIONS = {
  allowString: false,
  allowNumber: false,
  allowNullableObject: true,
  allowNullableBoolean: false,
  allowNullableString: false,
  allowNullableNumber: false,
  allowNullableEnum: false,
  allowAny: false,
};
const NEVER_ASSERT = { assertionStyle: 'never' };
const ASSERTION = `${TYPESCRIPT}/consistent-type-assertions`;
const PUBLIC_EXPORTS: PublicExports = { 'packages/kernel/src/a.ts': ['a'] };

interface Setting {
  readonly gate: 'root' | 'changed' | 'both';
  readonly level: 'error' | 'warn' | 'off';
  readonly options?: readonly unknown[];
  readonly files?: readonly string[];
}

interface Row {
  readonly id: string;
  readonly host: readonly string[];
  readonly internal: readonly Setting[];
}

type RuleModule = NonNullable<ESLint.Plugin['rules']>[string];

const row = (
  id: string,
  internal: readonly Setting[],
  host: readonly string[] = ['eslint'],
): Row => ({ id, host, internal });

const on = (fields: Partial<Setting> = {}): Setting => ({
  gate: 'changed',
  level: 'error',
  ...fields,
});

function rule(...options: readonly string[]): RuleModule {
  const properties = Object.fromEntries(options.map((name) => [name, {}]));
  return {
    meta: { schema: [{ type: 'object', properties, additionalProperties: false }] },
    create: () => ({}),
  };
}

function plugin(rules: Readonly<Record<string, RuleModule>>): ESLint.Plugin {
  return { rules: { ...rules } };
}

const isConfigList = (value: unknown): value is readonly Linter.Config[] =>
  Array.isArray(value) &&
  value.every((block) => typeof block === 'object' && block !== null && !Array.isArray(block));

async function blocksOf(rows: readonly Row[]): Promise<readonly Linter.Config[]> {
  const loaded: unknown = await import(pathToFileURL(GENERATOR_ENTRY).href);
  const build: unknown =
    typeof loaded === 'object' && loaded !== null
      ? Reflect.get(loaded, 'buildHostBlocks')
      : undefined;
  const blocks: unknown =
    typeof build === 'function'
      ? Reflect.apply(build, undefined, ['eslint', [], rows, 'changed'])
      : [];
  return isConfigList(blocks) ? blocks : [];
}

const OURS_PLUGIN = plugin({
  alpha: rule('allowDirs', 'anywhere'),
  beta: rule(),
  gamma: rule(),
  'airlock-at-edges': rule('allowDirs'),
  'unwrap-at-edges': rule('allowDirs', 'anywhere'),
  'kernel-boundary': rule(),
});

async function sourcesOf(
  rows: readonly Row[],
  extra: Partial<RuleSources> = {},
): Promise<RuleSources> {
  return { ours: OURS_PLUGIN, local: plugin({}), blocks: await blocksOf(rows), ...extra };
}

const HOST: Linter.Config = {
  files: ['**/*.ts'],
  plugins: {
    [TYPESCRIPT]: plugin({
      'consistent-type-imports': rule('prefer'),
      'consistent-type-assertions': rule('assertionStyle'),
      'promise-function-async': rule(),
      [STRICT_BOOLEAN_NAME]: rule(...Object.keys(STRICT_BOOLEAN_OPTIONS)),
    }),
  },
};

async function rulesAt(
  file: string,
  sources: RuleSources,
  earlier: readonly Linter.Config[] = [],
): Promise<Readonly<Record<string, unknown>>> {
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [HOST, ...earlier, ...fullSet(sources)],
  });
  const config: unknown = await eslint.calculateConfigForFile(path.join(ROOT, file));
  const found: unknown = Reflect.get(Object(config), 'rules');
  return typeof found === 'object' && found !== null
    ? Object.fromEntries(Object.entries(found))
    : {};
}

function severity(entry: unknown): unknown {
  return Array.isArray(entry) ? Reflect.get(entry, 0) : entry;
}

function options(entry: unknown): readonly unknown[] {
  return Array.isArray(entry) ? entry.slice(1) : [];
}

function namedIn(sources: RuleSources): readonly string[] {
  return fullSet(sources).flatMap((config) => Object.keys(config.rules ?? {}));
}

describe('[changed-lint-rules] the full rule set from the rows', () => {
  it('[CLR-1] every row with a changed or both setting is an error with the options of its setting, and a root-only row is absent', async () => {
    const rows = [
      row(`${OURS}/alpha`, [on({ options: [{ allowDirs: BORDER_DIRS }] })]),
      row(`${OURS}/beta`, [on({ gate: 'both' })]),
      row(`${OURS}/gamma`, [on({ gate: 'root' })]),
    ];
    const rules = await rulesAt(CORE_FILE, await sourcesOf(rows));
    expect(severity(rules[`${OURS}/alpha`])).toBe(ERROR);
    expect(options(rules[`${OURS}/alpha`])).toEqual([{ allowDirs: BORDER_DIRS }]);
    expect(severity(rules[`${OURS}/beta`])).toBe(ERROR);
    expect(rules[`${OURS}/gamma`]).toBeUndefined();
  });

  it('[CLR-2] a row scoped by files is on only in those folders and a later off setting decides for a file that matches both', async () => {
    const rows = [row(`${OURS}/alpha`, [on({ files: SRC }), on({ level: 'off', files: CLI })])];
    const sources = await sourcesOf(rows);
    const found = await Promise.all(
      [CORE_FILE, CLI_FILE, SPEC_FILE, TOOL_FILE].map(async (file) =>
        severity((await rulesAt(file, sources))[`${OURS}/alpha`]),
      ),
    );
    expect(found).toEqual([ERROR, OFF, undefined, undefined]);
  });

  it('[CLR-3] [regression] the border options come from the row and nothing is added to a row that gave none', async () => {
    const rows = [
      row(`${OURS}/airlock-at-edges`, [on({ options: [{ allowDirs: BORDER_DIRS }] })]),
      row(`${OURS}/unwrap-at-edges`, [
        on({ options: [{ allowDirs: BORDER_DIRS, anywhere: true }] }),
      ]),
      row(`${OURS}/alpha`, [on()]),
    ];
    const rules = await rulesAt(CORE_FILE, await sourcesOf(rows));
    expect(options(rules[`${OURS}/airlock-at-edges`])).toEqual([{ allowDirs: BORDER_DIRS }]);
    expect(options(rules[`${OURS}/unwrap-at-edges`])).toEqual([
      { allowDirs: BORDER_DIRS, anywhere: true },
    ]);
    expect(options(rules[`${OURS}/alpha`])).toEqual([]);
  });

  it('[CLR-4] [regression] a row with an off setting for the kernel is off in the kernel and an error elsewhere', async () => {
    const id = `${OURS}/kernel-boundary`;
    const sources = await sourcesOf([row(id, [on(), on({ level: 'off', files: KERNEL })])]);
    const files = [CORE_FILE, SPEC_FILE, TOOL_FILE, KERNEL_FILE, KERNEL_SPEC];
    const found = await Promise.all(
      files.map(async (file) => severity((await rulesAt(file, sources))[id])),
    );
    expect(found).toEqual([ERROR, ERROR, ERROR, OFF, OFF]);
  });

  it('[CLR-5] a rule of a plugin that has no row gets no entry', async () => {
    const sources = await sourcesOf([row(`${OURS}/beta`, [on()])]);
    const named = namedIn(sources);
    expect(named).toContain(`${OURS}/beta`);
    expect(named.filter((name) => name.endsWith('/alpha') || name.endsWith('/gamma'))).toEqual([]);
  });

  it('[CLR-6] [regression] the publicExports option reaches only a rule whose schema declares it', async () => {
    const rows = [row(`${OURS}/documented`, [on()]), row(`${OURS}/plain`, [on()])];
    const ours = plugin({ documented: rule('publicExports'), plain: rule() });
    const given = await sourcesOf(rows, { ours, publicExports: PUBLIC_EXPORTS });
    for (const file of [CORE_FILE, SPEC_FILE, TOOL_FILE]) {
      const rules = await rulesAt(file, given);
      expect(severity(rules[`${OURS}/documented`])).toBe(ERROR);
      expect(options(rules[`${OURS}/documented`])).toEqual([{ publicExports: PUBLIC_EXPORTS }]);
      expect(options(rules[`${OURS}/plain`])).toEqual([]);
    }
    for (const bare of [
      await sourcesOf(rows, { ours }),
      await sourcesOf(rows, { ours, publicExports: NO_PUBLIC_EXPORTS }),
    ]) {
      const rules = await rulesAt(CORE_FILE, bare);
      expect(severity(rules[`${OURS}/documented`])).toBe(ERROR);
      expect(options(rules[`${OURS}/documented`])).toEqual([]);
    }
  });

  it('[CLR-1786] [regression] the promise rule is an error everywhere except the six synchronous-contract files', async () => {
    const sources = await sourcesOf([]);
    const found = async (files: readonly string[]): Promise<readonly unknown[]> =>
      Promise.all(
        files.map(async (file) =>
          severity((await rulesAt(file, sources, promiseAsyncSet()))[PROMISE_ASYNC]),
        ),
      );
    expect(await found(ASYNC_CHECKED)).toEqual(ASYNC_CHECKED.map(() => ERROR));
    expect(await found(SYNC_CONTRACTS)).toEqual(SYNC_CONTRACTS.map(() => OFF));
  });

  it('[SB-5] the strict-boolean-expressions row is an error with its options on source and tool scripts and off on tools/scripts/test', async () => {
    const sources = await sourcesOf([
      row(STRICT_BOOLEAN, [
        on({ options: [STRICT_BOOLEAN_OPTIONS], files: [...SRC, ...TOOL_SCRIPTS] }),
        on({ level: 'off', files: TOOL_TESTS }),
      ]),
    ]);
    for (const file of [CORE_FILE, TOOL_FILE]) {
      const entry = (await rulesAt(file, sources))[STRICT_BOOLEAN];
      expect(severity(entry)).toBe(ERROR);
      expect(options(entry)).toEqual([STRICT_BOOLEAN_OPTIONS]);
    }
    expect(severity((await rulesAt(TOOL_SPEC_FILE, sources))[STRICT_BOOLEAN])).toBe(OFF);
    expect((await rulesAt(SPEC_FILE, sources))[STRICT_BOOLEAN]).toBeUndefined();
  });

  it('[CLR-7] REPO_ROWS carries the assertion ban, and fullSet turns it into an error on every kind of file', async () => {
    expect(REPO_ROWS).toEqual([
      { id: TYPE_ASSERTION_RULE, host: ['eslint'], internal: [on({ options: [NEVER_ASSERT] })] },
    ]);
    const sources = await sourcesOf(REPO_ROWS);
    for (const file of [CORE_FILE, SPEC_FILE, TOOL_FILE, KERNEL_FILE]) {
      const rules = await rulesAt(file, sources);
      expect(severity(rules[ASSERTION]), file).toBe(ERROR);
      expect(options(rules[ASSERTION]), file).toEqual([NEVER_ASSERT]);
    }
  });

  it('[CLR-8] [regression] fullSet names no assertion rule for a caller that passes no rows', async () => {
    expect(namedIn(await sourcesOf([row(`${OURS}/beta`, [on()])]))).not.toContain(ASSERTION);
    expect(namedIn(await sourcesOf([]))).not.toContain(ASSERTION);
  });

  it('[CLR-9] [regression] the hint table has one sentence for the assertion rule and none for a rule without a hint', () => {
    expect(RULE_HINTS[TYPE_ASSERTION_RULE]).toMatch(/type guard/);
    expect(RULE_HINTS['no-eval']).toBeUndefined();
    expect(Object.keys(RULE_HINTS)).toEqual([TYPE_ASSERTION_RULE]);
  });

  it('[CLR-10] a row limited to oxlint is absent from the set', async () => {
    const sources = await sourcesOf([row(`${OURS}/beta`, [on()], ['oxlint'])]);
    expect(namedIn(sources)).toEqual([]);
  });

  it('[CLR-11] no rows give only the entry that registers the plugins', async () => {
    const entries = fullSet(await sourcesOf([]));
    expect(entries).toHaveLength(1);
    expect(Object.keys(entries[0]?.plugins ?? {}).toSorted()).toEqual([OURS, 'local']);
    expect(entries[0]?.rules ?? {}).toEqual({});
  });
});

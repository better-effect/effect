import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { NO_PUBLIC_EXPORTS } from '../changed-lint-public.ts';
import type { PublicExports } from '../changed-lint-public.ts';
import { fullSet, promiseAsyncSet } from '../changed-lint-rules.ts';
import type { RuleSources } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const ERROR = 2;
const OFF = 0;
const OURS = '@better-effect';
const TYPESCRIPT = '@typescript-eslint';
const BORDER_DIRS: readonly string[] = ['packages/kernel', 'tools/scripts/airlocks'];
const CORE_FILE = 'packages/core/src/a.ts';
const CLI_FILE = 'packages/cli/src/a.ts';
const LINT_FILE = 'packages/lint/src/a.ts';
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
const BORROWED_OPTIONS = { prefer: 'type-imports' };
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
const PUBLIC_EXPORTS: PublicExports = { 'packages/kernel/src/a.ts': ['a'] };
const ASSERTION_NAME = 'consistent-type-assertions';
const ASSERTION = `${TYPESCRIPT}/${ASSERTION_NAME}`;
const NEVER_ASSERT = { assertionStyle: 'never' };
const REMOVED_EXPORTS: readonly string[] = ['REPO_ROWS', 'RULE_HINTS', 'TYPE_ASSERTION_RULE'];
const CHANGED_BLOCKS_ENTRY = path.join(ROOT, 'packages/lint/src/repo/changed-blocks.ts');
const SCOPED: readonly string[] = [
  `${OURS}/core-mcwa-only`,
  `${OURS}/no-runtime-sniffing`,
  `${OURS}/no-top-level-await`,
  `${OURS}/no-weakmap-side-table`,
  'local/no-module-state',
];

type RuleModule = NonNullable<ESLint.Plugin['rules']>[string];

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

const SOURCES: RuleSources = {
  ours: plugin({
    alpha: rule('allowDirs', 'anywhere'),
    'airlock-at-edges': rule('allowDirs'),
    'unwrap-at-edges': rule('allowDirs', 'anywhere'),
    'core-mcwa-only': rule(),
    'no-runtime-sniffing': rule(),
    'no-top-level-await': rule(),
    'no-weakmap-side-table': rule(),
    'explicit-return-type': rule(),
  }),
  local: plugin({ 'no-export-all': rule(), 'no-module-state': rule() }),
  borrowed: [
    { id: 'no-eval', options: [] },
    { id: `${TYPESCRIPT}/consistent-type-imports`, options: [BORROWED_OPTIONS] },
  ],
};

const HOST: Linter.Config = {
  files: ['**/*.ts'],
  plugins: {
    [TYPESCRIPT]: plugin({
      'consistent-type-imports': rule('prefer'),
      [ASSERTION_NAME]: rule('assertionStyle'),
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

async function severities(file: string, ids: readonly string[]): Promise<readonly unknown[]> {
  const rules = await rulesAt(file, SOURCES);
  return ids.map((id) => severity(rules[id]));
}

function namedIn(sources: RuleSources): readonly string[] {
  return fullSet(sources).flatMap((config) => Object.keys(config.rules ?? {}));
}

const isConfigList = (value: unknown): value is readonly Linter.Config[] =>
  Array.isArray(value) && value.every((block) => typeof block === 'object' && block !== null);

async function assertionBlocks(): Promise<readonly Linter.Config[]> {
  const loaded: unknown = await import(pathToFileURL(CHANGED_BLOCKS_ENTRY).href);
  const build: unknown =
    typeof loaded === 'object' && loaded !== null
      ? Reflect.get(loaded, 'changedBlocks')
      : undefined;
  const blocks: unknown = typeof build === 'function' ? Reflect.apply(build, undefined, [[]]) : [];
  return (isConfigList(blocks) ? blocks : []).flatMap((block) => {
    const entry = block.rules?.[ASSERTION];
    return entry === undefined ? [] : [{ ...block, rules: { [ASSERTION]: entry } }];
  });
}

describe('[changed-lint-rules] the full rule set', () => {
  it('[CLR-1] every rule of both plugins and every borrowed rule with its options is an error', async () => {
    const off: Linter.Config = { files: ['**/*.ts'], rules: { 'no-eval': 'off' } };
    const rules = await rulesAt(CORE_FILE, SOURCES, [off]);
    const ids = [
      ...Object.keys(SOURCES.ours.rules ?? {}).map((name) => `${OURS}/${name}`),
      ...Object.keys(SOURCES.local.rules ?? {}).map((name) => `local/${name}`),
      'no-eval',
      `${TYPESCRIPT}/consistent-type-imports`,
    ];
    expect(ids.filter((id) => severity(rules[id]) !== ERROR)).toEqual([]);
    expect(options(rules[`${TYPESCRIPT}/consistent-type-imports`])).toEqual([BORROWED_OPTIONS]);
  });

  it('[CLR-2] the repository-only rules run only on the folders they were made for', async () => {
    const expected: readonly (readonly [string, readonly number[]])[] = [
      [CORE_FILE, [ERROR, ERROR, ERROR, ERROR, ERROR]],
      [CLI_FILE, [OFF, OFF, ERROR, ERROR, ERROR]],
      [LINT_FILE, [OFF, OFF, ERROR, ERROR, ERROR]],
      [KERNEL_FILE, [ERROR, ERROR, ERROR, ERROR, OFF]],
      [SPEC_FILE, [OFF, OFF, OFF, OFF, OFF]],
      [TOOL_FILE, [OFF, OFF, OFF, OFF, OFF]],
    ];
    const found = await Promise.all(
      expected.map(async ([file]) => [file, await severities(file, SCOPED)]),
    );
    expect(found).toEqual(expected);
    expect(await severities(SPEC_FILE, [`${OURS}/alpha`])).toEqual([ERROR]);
  });

  it('[CLR-3] a border option is passed only when the schema of the border rule declares it', async () => {
    const declared = await rulesAt(CORE_FILE, SOURCES);
    expect(options(declared[`${OURS}/airlock-at-edges`])).toEqual([{ allowDirs: BORDER_DIRS }]);
    expect(options(declared[`${OURS}/unwrap-at-edges`])).toEqual([
      { allowDirs: BORDER_DIRS, anywhere: true },
    ]);
    expect(options(declared[`${OURS}/alpha`])).toEqual([]);
    const older = await rulesAt(CORE_FILE, {
      ...SOURCES,
      ours: plugin({ 'airlock-at-edges': rule('edgeDirs'), 'unwrap-at-edges': rule('allowDirs') }),
    });
    expect(options(older[`${OURS}/airlock-at-edges`])).toEqual([]);
    expect(options(older[`${OURS}/unwrap-at-edges`])).toEqual([{ allowDirs: BORDER_DIRS }]);
  });

  it('[CLR-4] kernel-boundary is on outside the kernel when the plugin has it, and unnamed when it does not', async () => {
    const id = `${OURS}/kernel-boundary`;
    const sources: RuleSources = {
      ...SOURCES,
      ours: plugin({ ...SOURCES.ours.rules, 'kernel-boundary': rule() }),
    };
    const files = [CORE_FILE, SPEC_FILE, TOOL_FILE, KERNEL_FILE, KERNEL_SPEC];
    const found = await Promise.all(
      files.map(async (file) => severity((await rulesAt(file, sources))[id])),
    );
    expect(found).toEqual([ERROR, ERROR, ERROR, OFF, OFF]);
    expect(namedIn(SOURCES).filter((name) => name.endsWith('kernel-boundary'))).toEqual([]);
  });

  it('[CLR-5] a plugin without a scoped rule gets no entry for that rule', () => {
    const named = namedIn({
      ours: plugin({ alpha: rule() }),
      local: plugin({ 'no-export-all': rule() }),
      borrowed: [],
    });
    expect([...new Set(named)].toSorted()).toEqual([
      `${OURS}/alpha`,
      STRICT_BOOLEAN,
      'local/no-export-all',
    ]);
  });

  it('[CLR-6] the publicExports option reaches only a rule whose schema declares it', async () => {
    const sources: RuleSources = {
      ...SOURCES,
      ours: plugin({ documented: rule('publicExports'), plain: rule() }),
      publicExports: PUBLIC_EXPORTS,
    };
    for (const file of [CORE_FILE, SPEC_FILE, TOOL_FILE]) {
      const rules = await rulesAt(file, sources);
      expect(severity(rules[`${OURS}/documented`])).toBe(ERROR);
      expect(options(rules[`${OURS}/documented`])).toEqual([{ publicExports: PUBLIC_EXPORTS }]);
      expect(options(rules[`${OURS}/plain`])).toEqual([]);
    }
    const bare: RuleSources = { ...SOURCES, ours: sources.ours };
    for (const given of [bare, { ...bare, publicExports: NO_PUBLIC_EXPORTS }]) {
      const rules = await rulesAt(CORE_FILE, given);
      expect(severity(rules[`${OURS}/documented`])).toBe(ERROR);
      expect(options(rules[`${OURS}/documented`])).toEqual([]);
    }
  });

  it('[CLR-1786] [regression] the promise rule is an error everywhere except the six synchronous-contract files', async () => {
    const found = async (files: readonly string[]): Promise<readonly unknown[]> =>
      Promise.all(
        files.map(async (file) =>
          severity((await rulesAt(file, SOURCES, promiseAsyncSet()))[PROMISE_ASYNC]),
        ),
      );
    expect(await found(ASYNC_CHECKED)).toEqual(ASYNC_CHECKED.map(() => ERROR));
    expect(await found(SYNC_CONTRACTS)).toEqual(SYNC_CONTRACTS.map(() => OFF));
  });

  it('[SB-5] strict-boolean-expressions is an error with its options on source and tool scripts only', async () => {
    for (const file of [CORE_FILE, TOOL_FILE]) {
      const entry = (await rulesAt(file, SOURCES))[STRICT_BOOLEAN];
      expect(severity(entry)).toBe(ERROR);
      expect(options(entry)).toEqual([STRICT_BOOLEAN_OPTIONS]);
    }
    for (const file of [SPEC_FILE, TOOL_SPEC_FILE]) {
      expect((await rulesAt(file, SOURCES))[STRICT_BOOLEAN]).toBeUndefined();
    }
  });

  it('[CLR-7] the module no longer exports REPO_ROWS, RULE_HINTS or TYPE_ASSERTION_RULE', async () => {
    const loaded: unknown = await import('../changed-lint-rules.ts');
    expect(typeof loaded === 'object' && loaded !== null).toBe(true);
    const present = REMOVED_EXPORTS.filter(
      (name) => typeof loaded === 'object' && loaded !== null && Reflect.has(loaded, name),
    );
    expect(present).toEqual([]);
  });

  it('[CLR-8] fullSet built from rows that contain the assertion row turns it into an error on a source file and on a spec file', async () => {
    const blocks = await assertionBlocks();
    expect(blocks.length).toBeGreaterThan(0);
    const sources: RuleSources = { ours: plugin({}), local: plugin({}), blocks };
    for (const file of [CORE_FILE, SPEC_FILE]) {
      const rules = await rulesAt(file, sources);
      expect(severity(rules[ASSERTION]), file).toBe(ERROR);
      expect(options(rules[ASSERTION]), file).toEqual([NEVER_ASSERT]);
    }
  });

  it('[CLR-9] [regression] fullSet names no assertion rule when the rows have none', () => {
    const named = namedIn({ ours: plugin({ alpha: rule() }), local: plugin({}), blocks: [] });
    expect(named).not.toContain(ASSERTION);
    expect(named).toContain(`${OURS}/alpha`);
  });
});

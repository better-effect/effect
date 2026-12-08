import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { NO_PUBLIC_EXPORTS } from '../changed-lint-public.ts';
import type { PublicExports } from '../changed-lint-public.ts';
import {
  RULE_HINTS,
  TYPE_ASSERTION_RULE,
  changedBlocks,
  changedSet,
  promiseAsyncSet,
  repoRows,
} from '../changed-lint-rules.ts';
import type { ChangedBlock, ChangedSources, RepoRow } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const ERROR = 2;
const WARN = 1;
const OFF = 0;
const OURS = '@better-effect';
const TYPESCRIPT = '@typescript-eslint';
const BORDER_DIRS: readonly string[] = ['packages/kernel', 'tools/scripts/airlocks'];
const KERNEL_GLOB = 'packages/kernel/**';
const CORE_FILE = 'packages/core/src/a.ts';
const KERNEL_FILE = 'packages/kernel/src/a.ts';
const SPEC_FILE = 'packages/core/test/a.spec.ts';
const TOOL_FILE = 'tools/scripts/a.ts';
const TOOL_PACKAGE_FILE = 'packages/tools/a/src/a.ts';
const TOOL_PACKAGE_SPEC_FILE = 'packages/tools/a/test/a.spec.ts';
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
const NEVER_ASSERT = { assertionStyle: 'never' };
const DOT_NOTATION_RULE = `${TYPESCRIPT}/dot-notation`;
const ASSERTED_FILES: readonly string[] = [CORE_FILE, SPEC_FILE, TOOL_FILE, KERNEL_FILE];
const MODULE_STATE = 'local/no-module-state';
const EXPORT_ALL = 'local/no-export-all';
const ROOT_ONLY: readonly string[] = [`${TYPESCRIPT}/no-explicit-any`, 'complexity', 'max-depth'];
const SCOPED_RULE = 'x/scoped';
const AIRLOCK_AT_EDGES = `${OURS}/airlock-at-edges`;
const UNWRAP_AT_EDGES = `${OURS}/unwrap-at-edges`;
const BORDER_OPTIONS = {
  allowDirs: ['packages/kernel'],
  airlockDirs: ['tools/scripts/airlocks'],
};
const SCOPED_OPTIONS = { depth: 2 };
const SCOPED_ROW: RepoRow = {
  id: SCOPED_RULE,
  host: ['eslint'],
  internal: [
    {
      gate: 'changed',
      level: 'error',
      files: ['packages/*/src/**/*.ts'],
      options: [SCOPED_OPTIONS],
    },
    { gate: 'changed', level: 'off', files: [KERNEL_GLOB] },
    { gate: 'root', level: 'warn', files: ['tools/scripts/**/*.ts'] },
  ],
};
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

const BLOCKS: readonly ChangedBlock[] = [
  {
    rules: {
      'no-eval': 'error',
      [`${TYPESCRIPT}/consistent-type-imports`]: ['error', BORROWED_OPTIONS],
    },
  },
  { files: ['packages/*/src/**/*.ts'], rules: { [`${OURS}/alpha`]: 'warn' } },
  { files: [KERNEL_GLOB], rules: { [`${OURS}/alpha`]: 'off' } },
];

const SOURCES: ChangedSources = {
  ours: plugin({
    alpha: rule(),
    documented: rule('allowDirs', 'publicExports'),
    plain: rule('allowDirs'),
  }),
  local: plugin({ 'no-export-all': rule() }),
  blocks: BLOCKS,
};

const HOST: Linter.Config = {
  files: ['**/*.ts'],
  plugins: {
    [TYPESCRIPT]: plugin({
      'consistent-type-imports': rule('prefer'),
      'consistent-type-assertions': rule('assertionStyle'),
      'dot-notation': rule(),
      'promise-function-async': rule(),
      [STRICT_BOOLEAN_NAME]: rule(...Object.keys(STRICT_BOOLEAN_OPTIONS)),
    }),
  },
};

async function rulesAt(
  file: string,
  sources: ChangedSources,
  earlier: readonly Linter.Config[] = [],
): Promise<Readonly<Record<string, unknown>>> {
  return await effective(file, [...earlier, ...changedSet(sources)]);
}

async function effective(
  file: string,
  set: readonly Linter.Config[],
): Promise<Readonly<Record<string, unknown>>> {
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [HOST, ...set],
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

async function realBlocks(
  rows: readonly RepoRow[],
  ids: readonly string[],
): Promise<readonly ChangedBlock[]> {
  return (await changedBlocks(rows)).map((block) => ({
    ...block,
    rules: Object.fromEntries(Object.entries(block.rules).filter(([id]) => ids.includes(id))),
  }));
}

function namedIn(blocks: readonly ChangedBlock[]): readonly string[] {
  return blocks.flatMap((block) => Object.keys(block.rules));
}

describe('[changed-lint-rules] the full rule set', () => {
  it('[CLR-1] every rule of every block is in the set with its level and options, in block order', async () => {
    const off: Linter.Config = { files: ['**/*.ts'], rules: { 'no-eval': 'off' } };
    const rules = await rulesAt(CORE_FILE, SOURCES, [off]);
    expect(severity(rules['no-eval'])).toBe(ERROR);
    expect(severity(rules[`${OURS}/alpha`])).toBe(WARN);
    expect(options(rules[`${TYPESCRIPT}/consistent-type-imports`])).toStrictEqual([
      BORROWED_OPTIONS,
    ]);
    const given = changedSet(SOURCES).slice(1);
    expect(given.map((config) => Object.keys(config.rules ?? {}))).toStrictEqual(
      BLOCKS.map((block) => Object.keys(block.rules)),
    );
  });

  it('[CLR-2] a block with files applies to those files only, and a later block wins', async () => {
    const found = await Promise.all(
      [CORE_FILE, KERNEL_FILE, SPEC_FILE].map(async (file) =>
        severity((await rulesAt(file, SOURCES))[`${OURS}/alpha`]),
      ),
    );
    expect(found).toStrictEqual([WARN, OFF, undefined]);
  });

  it('[CLR-3] the first entry registers both plugins and allows inline config', () => {
    const [first] = changedSet(SOURCES);
    expect(first?.linterOptions).toStrictEqual({ noInlineConfig: false });
    expect(first?.plugins?.[OURS]).toBe(SOURCES.ours);
    expect(first?.plugins?.['local']).toBe(SOURCES.local);
    expect(first?.files).toBeUndefined();
  });

  it('[CLR-4] publicExports reaches only a rule whose schema declares it, and an off entry stays off', async () => {
    const border = { allowDirs: BORDER_DIRS };
    const blocks: readonly ChangedBlock[] = [
      {
        rules: {
          [`${OURS}/documented`]: ['error', border],
          [`${OURS}/plain`]: ['error', border],
        },
      },
      { files: [KERNEL_GLOB], rules: { [`${OURS}/documented`]: 'off' } },
    ];
    const sources: ChangedSources = { ...SOURCES, blocks, publicExports: PUBLIC_EXPORTS };
    const rules = await rulesAt(CORE_FILE, sources);
    expect(options(rules[`${OURS}/documented`])).toStrictEqual([
      { ...border, publicExports: PUBLIC_EXPORTS },
    ]);
    expect(options(rules[`${OURS}/plain`])).toStrictEqual([border]);
    expect(severity((await rulesAt(KERNEL_FILE, sources))[`${OURS}/documented`])).toBe(OFF);
    for (const given of [
      { ...SOURCES, blocks },
      { ...SOURCES, blocks, publicExports: NO_PUBLIC_EXPORTS },
    ]) {
      const plainRules = await rulesAt(CORE_FILE, given);
      expect(options(plainRules[`${OURS}/documented`])).toStrictEqual([border]);
    }
  });

  it('[CLR-5] a rule that no plugin of ours has gets no injected option', () => {
    const rules = { 'no-eval': 'error', [`${OURS}/absent`]: 'error' } as const;
    const set = changedSet({ ...SOURCES, blocks: [{ rules }], publicExports: PUBLIC_EXPORTS });
    expect(set.at(-1)?.rules).toStrictEqual(rules);
  });

  it('[CLR-6] empty blocks give the plugin entry only', () => {
    const set = changedSet({ ...SOURCES, blocks: [] });
    expect(set).toHaveLength(1);
    expect(Object.keys(set[0]?.rules ?? {})).toStrictEqual([]);
  });

  it('[CLR-7] the repository rows carry the assertion ban and dot-notation, and both are errors on every kind of file', async () => {
    const rows = repoRows();
    expect(rows).toMatchObject([
      {
        id: TYPE_ASSERTION_RULE,
        host: ['eslint'],
        internal: [{ gate: 'changed', level: 'error' }],
      },
      { id: DOT_NOTATION_RULE, host: ['eslint'], internal: [{ gate: 'changed', level: 'error' }] },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.internal[0]?.options ?? [])).toStrictEqual([[NEVER_ASSERT], []]);
    const blocks = await realBlocks(rows, [TYPE_ASSERTION_RULE, DOT_NOTATION_RULE]);
    for (const file of ASSERTED_FILES) {
      const rules = await rulesAt(file, { ...SOURCES, blocks });
      expect(severity(rules[TYPE_ASSERTION_RULE]), file).toBe(ERROR);
      expect(options(rules[TYPE_ASSERTION_RULE]), file).toStrictEqual([NEVER_ASSERT]);
      expect(severity(rules[DOT_NOTATION_RULE]), file).toBe(ERROR);
      expect(options(rules[DOT_NOTATION_RULE]), file).toStrictEqual([]);
    }
  });

  it('[CLR-8] without the repository rows no block names the assertion ban or dot-notation', async () => {
    const blocks = await realBlocks([], [TYPE_ASSERTION_RULE, DOT_NOTATION_RULE]);
    expect(namedIn(blocks)).toStrictEqual([]);
  });

  it('[CLR-9][regression] the hint table has one sentence for the assertion rule and none for a rule without a hint', () => {
    expect(RULE_HINTS[TYPE_ASSERTION_RULE]).toMatch(/type guard/);
    expect(RULE_HINTS['no-eval']).toBeUndefined();
    expect(Object.keys(RULE_HINTS)).toStrictEqual([TYPE_ASSERTION_RULE]);
  });

  it('[CLR-1786][regression] the promise rule is an error everywhere except the six synchronous-contract files', async () => {
    const found = async (files: readonly string[]): Promise<readonly unknown[]> =>
      await Promise.all(
        files.map(async (file) =>
          severity((await effective(file, promiseAsyncSet()))[PROMISE_ASYNC]),
        ),
      );
    expect(await found(ASYNC_CHECKED)).toStrictEqual(ASYNC_CHECKED.map(() => ERROR));
    expect(await found(SYNC_CONTRACTS)).toStrictEqual(SYNC_CONTRACTS.map(() => OFF));
  });

  it('[CLR-10] changedBlocks gives the eslint blocks of the changed gate with no extra rows', async () => {
    const names = namedIn(await changedBlocks([]));
    const wanted = [MODULE_STATE, STRICT_BOOLEAN, EXPORT_ALL];
    expect(wanted.filter((name) => !names.includes(name))).toStrictEqual([]);
    expect(names.filter((name) => name.startsWith('typescript/'))).toStrictEqual([]);
    expect(names.filter((name) => ROOT_ONLY.includes(name))).toStrictEqual([]);
  });

  it('[CLR-11] an extra row keeps its changed settings in order and drops its root setting', async () => {
    const blocks = await realBlocks([SCOPED_ROW], [SCOPED_RULE]);
    const host: Linter.Config = {
      files: ['**/*.ts'],
      plugins: { x: plugin({ scoped: rule(...Object.keys(SCOPED_OPTIONS)) }) },
    };
    const entryAt = async (file: string): Promise<unknown> =>
      (await rulesAt(file, { ...SOURCES, blocks }, [host]))[SCOPED_RULE];
    expect(await entryAt(CORE_FILE)).toStrictEqual([ERROR, SCOPED_OPTIONS]);
    expect(severity(await entryAt(KERNEL_FILE))).toBe(OFF);
    expect(await entryAt(TOOL_FILE)).toBeUndefined();
  });

  it('[CLR-12] an extra row with an unknown gate is refused with a message that names the row', async () => {
    const bad = { id: 'x/bad', host: ['eslint'], internal: [{ gate: 'both', level: 'error' }] };
    const refused = async (): Promise<unknown> => {
      const built: unknown = await Reflect.apply(changedBlocks, undefined, [[bad]]);
      return built;
    };
    await expect(refused()).rejects.toThrow(/x\/bad.*unknown gate/u);
  });

  it('[CLR-13] both border rules get the kernel exemption and the tools airlock folder', async () => {
    const blocks = await realBlocks([], [AIRLOCK_AT_EDGES, UNWRAP_AT_EDGES]);
    const entries = (id: string): readonly unknown[] =>
      blocks.flatMap((block) => (id in block.rules ? [block.rules[id]] : []));
    expect(entries(AIRLOCK_AT_EDGES)).toStrictEqual([['error', BORDER_OPTIONS]]);
    expect(entries(UNWRAP_AT_EDGES)).toStrictEqual([
      ['error', { anywhere: true, ...BORDER_OPTIONS }],
    ]);
  });

  it('[SB-5] strict-boolean-expressions is an error with its options on source and tool scripts only', async () => {
    const blocks = await realBlocks(repoRows(), [STRICT_BOOLEAN]);
    const sources: ChangedSources = { ...SOURCES, blocks };
    for (const file of [CORE_FILE, TOOL_FILE]) {
      const entry = (await rulesAt(file, sources))[STRICT_BOOLEAN];
      expect(severity(entry)).toBe(ERROR);
      expect(options(entry)).toStrictEqual([STRICT_BOOLEAN_OPTIONS]);
    }
    for (const file of [SPEC_FILE, TOOL_SPEC_FILE]) {
      expect(severity((await rulesAt(file, sources))[STRICT_BOOLEAN]) ?? OFF).toBe(OFF);
    }
  });

  it('[CLR-13] strict-boolean-expressions is an error with its options on the source of a tool package and off in its tests', async () => {
    const blocks = await realBlocks(repoRows(), [STRICT_BOOLEAN]);
    const sources: ChangedSources = { ...SOURCES, blocks };
    for (const file of [TOOL_PACKAGE_FILE, TOOL_FILE]) {
      const entry = (await rulesAt(file, sources))[STRICT_BOOLEAN];
      expect(severity(entry)).toBe(ERROR);
      expect(options(entry)).toStrictEqual([STRICT_BOOLEAN_OPTIONS]);
    }
    expect(severity((await rulesAt(TOOL_PACKAGE_SPEC_FILE, sources))[STRICT_BOOLEAN]) ?? OFF).toBe(
      OFF,
    );
  });
});

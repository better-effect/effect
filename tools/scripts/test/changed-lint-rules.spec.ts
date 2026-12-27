import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { NO_PUBLIC_EXPORTS } from '../changed-lint-public.ts';
import type { PublicExports } from '../changed-lint-public.ts';
import { changedBlocks, changedHints, changedSet } from '../changed-lint-rules.ts';
import { repoLint } from '@better-effect/tools-lint-config';
import { LINT_CONFIG } from '../../config/lint/index.ts';
import type { RuleEntry } from '../../../packages/lint/src/presets.ts';
import type { ChangedBlock, ChangedSources, RepoRow } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const { gateBlocks } = repoLint(ROOT, LINT_CONFIG);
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
const RETIRED_PROMISE_ASYNC_EXPORTS: readonly string[] = [
  'promiseAsyncSet',
  'PROMISE_ASYNC_RULE',
  'SYNC_CONTRACT_FILES',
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
const PAGE_PATHS: readonly string[] = ['/api/kernel/a'];
const TYPE_ASSERTION_RULE = `${TYPESCRIPT}/consistent-type-assertions`;
const RETIRED_ASSERTION_EXPORTS: readonly string[] = [
  'TYPE_ASSERTION_RULE',
  'LISTED_PASS_SKIPPED_RULES',
  'listedSkipSet',
];
const DOT_NOTATION_RULE = `${TYPESCRIPT}/dot-notation`;
const DOT_NOTATION_FILES: readonly string[] = [CORE_FILE, SPEC_FILE, TOOL_FILE, KERNEL_FILE];
const MODULE_STATE = 'local/no-module-state';
const EXPORT_ALL = '@better-effect/no-wildcard-module-syntax';
const ROOT_ONLY: readonly string[] = [`${TYPESCRIPT}/no-explicit-any`, 'complexity', 'max-depth'];
const SCOPED_RULE = 'x/scoped';
const AIRLOCK_AT_EDGES = `${OURS}/airlock-at-edges`;
const UNWRAP_AT_EDGES = `${OURS}/unwrap-at-edges`;
const BORDER_OPTIONS = {
  allowDirs: ['packages/kernel'],
  airlockDirs: ['tools/scripts/airlocks'],
};
const AIRLOCK_MODULES: readonly string[] = [
  'packages/kernel/src/airlock',
  'packages/kernel/src/airlock-sync',
  'packages/core/src/index',
];
const UNWRAP_MODULES: readonly string[] = [
  'packages/kernel/src/result',
  'packages/kernel/src/index',
  'packages/core/src/index',
];
const SCOPED_OPTIONS = { depth: 2 };
const SCOPED_ROW: RepoRow = {
  id: SCOPED_RULE,
  host: ['eslint'],
  internal: [
    {
      gate: 'changed',
      level: 'error',
      files: ['src'],
      options: [SCOPED_OPTIONS],
    },
    { gate: 'changed', level: 'off', files: ['kernel'] },
    { gate: 'root', level: 'warn', files: ['tool-scripts'] },
  ],
};
type RuleModule = NonNullable<ESLint.Plugin['rules']>[string];

function rule(...names: readonly string[]): RuleModule {
  const properties = Object.fromEntries(names.map((name) => [name, {}]));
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

function changedEntry(entry: RuleEntry): Linter.RuleEntry {
  if (typeof entry !== 'object') return entry;
  const [level, ...ruleOptions] = entry;
  return [level, ...ruleOptions];
}

function rootBlocks(ids: readonly string[]): readonly ChangedBlock[] {
  return gateBlocks('eslint', 'root', []).map((block) => ({
    ...block,
    rules: Object.fromEntries(
      Object.entries(block.rules)
        .filter(([id]) => ids.includes(id))
        .map(([id, entry]) => [id, changedEntry(entry)]),
    ),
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

  it('[CLR-14] pagePaths reaches only a rule whose schema declares it, next to publicExports, and an empty list adds no option', async () => {
    const border = { allowDirs: BORDER_DIRS };
    const ours = plugin({
      linked: rule('allowDirs', 'publicExports', 'pagePaths'),
      documented: rule('allowDirs', 'publicExports'),
    });
    const blocks: readonly ChangedBlock[] = [
      {
        rules: {
          [`${OURS}/linked`]: ['error', border],
          [`${OURS}/documented`]: ['error', border],
        },
      },
      { files: [KERNEL_GLOB], rules: { [`${OURS}/linked`]: 'off' } },
    ];
    const sources: ChangedSources = { ...SOURCES, ours, blocks, publicExports: PUBLIC_EXPORTS };
    const given: ChangedSources = { ...sources, pagePaths: PAGE_PATHS };
    const rules = await rulesAt(CORE_FILE, given);
    expect(options(rules[`${OURS}/linked`])).toStrictEqual([
      { ...border, publicExports: PUBLIC_EXPORTS, pagePaths: PAGE_PATHS },
    ]);
    expect(options(rules[`${OURS}/documented`])).toStrictEqual([
      { ...border, publicExports: PUBLIC_EXPORTS },
    ]);
    expect(severity((await rulesAt(KERNEL_FILE, given))[`${OURS}/linked`])).toBe(OFF);
    const empty = await rulesAt(CORE_FILE, { ...sources, pagePaths: [] });
    expect(options(empty[`${OURS}/linked`])).toStrictEqual([
      { ...border, publicExports: PUBLIC_EXPORTS },
    ]);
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

  it('[CLR-7] the blocks of changedBlocks([]) make dot-notation an error on every kind of file', async () => {
    const blocks = await realBlocks([], [DOT_NOTATION_RULE]);
    for (const file of DOT_NOTATION_FILES) {
      const rules = await rulesAt(file, { ...SOURCES, blocks });
      expect(severity(rules[DOT_NOTATION_RULE]), file).toBe(ERROR);
      expect(options(rules[DOT_NOTATION_RULE]), file).toStrictEqual([]);
    }
  });

  it('[AB-1] the changed blocks hold no entry for the assertion ban', async () => {
    const names = namedIn(await changedBlocks([]));
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain(TYPE_ASSERTION_RULE);
  });

  it('[AB-2] the module exports no TYPE_ASSERTION_RULE, no LISTED_PASS_SKIPPED_RULES and no listedSkipSet', async () => {
    const exported = Object.keys(await import('../changed-lint-rules.ts'));
    for (const name of RETIRED_ASSERTION_EXPORTS) {
      expect(exported).not.toContain(name);
    }
  });

  it('[CLR-9] changedHints has one sentence, for the assertion ban, and it names a type guard', async () => {
    const hints = await changedHints();
    expect(Object.keys(hints)).toStrictEqual([TYPE_ASSERTION_RULE]);
    expect(hints[TYPE_ASSERTION_RULE]).toMatch(/type guard/);
  });

  it('[PF-3] the module exports nothing for the promise-function-async rule', async () => {
    const exported = Object.keys(await import('../changed-lint-rules.ts'));
    for (const name of RETIRED_PROMISE_ASYNC_EXPORTS) {
      expect(exported).not.toContain(name);
    }
  });

  it('[CLR-10] [regression] changedBlocks gives the eslint blocks of the changed gate with no extra rows', async () => {
    const names = namedIn(await changedBlocks([]));
    expect([MODULE_STATE, EXPORT_ALL].filter((name) => !names.includes(name))).toStrictEqual([]);
    expect(names.filter((name) => name.startsWith('typescript/'))).toStrictEqual([]);
    expect(names.filter((name) => ROOT_ONLY.includes(name))).toStrictEqual([]);
    expect(names).not.toContain(STRICT_BOOLEAN);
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
    expect(entries(AIRLOCK_AT_EDGES)).toStrictEqual([
      ['error', { ...BORDER_OPTIONS, airlockModules: AIRLOCK_MODULES }],
    ]);
    expect(entries(UNWRAP_AT_EDGES)).toStrictEqual([
      ['error', { ...BORDER_OPTIONS, anywhere: true, unwrapModules: UNWRAP_MODULES }],
    ]);
  });

  it('[SB-5] [regression] strict-boolean-expressions is a root error with its options on source and test files', async () => {
    const sources: ChangedSources = { ...SOURCES, blocks: rootBlocks([STRICT_BOOLEAN]) };
    const blocks = [...sources.blocks, ...(await realBlocks([], [STRICT_BOOLEAN]))];
    expect(namedIn(blocks)).toStrictEqual([STRICT_BOOLEAN]);
    for (const file of [CORE_FILE, TOOL_FILE, SPEC_FILE, TOOL_SPEC_FILE]) {
      const entry = (await rulesAt(file, sources))[STRICT_BOOLEAN];
      expect(entry).toStrictEqual([ERROR, STRICT_BOOLEAN_OPTIONS]);
    }
  });

  it('[CLR-13] [regression] strict-boolean-expressions is a root error with options on tool source and test files', async () => {
    const sources: ChangedSources = { ...SOURCES, blocks: rootBlocks([STRICT_BOOLEAN]) };
    const blocks = [...sources.blocks, ...(await realBlocks([], [STRICT_BOOLEAN]))];
    expect(namedIn(blocks)).toStrictEqual([STRICT_BOOLEAN]);
    for (const file of [TOOL_PACKAGE_FILE, TOOL_FILE, TOOL_PACKAGE_SPEC_FILE, TOOL_SPEC_FILE]) {
      const entry = (await rulesAt(file, sources))[STRICT_BOOLEAN];
      expect(entry).toStrictEqual([ERROR, STRICT_BOOLEAN_OPTIONS]);
    }
  });
});

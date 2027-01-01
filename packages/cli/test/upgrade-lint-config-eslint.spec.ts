import { afterAll, describe, expect, it } from '@rstest/core';
import {
  ESLINT_FILE,
  ESLINT_IMPORT,
  MIGRATE_SPREAD,
  NAMESPACE_RULE,
  OFF_RULE,
  OXLINT_FILE,
  STRICT_SPREAD,
  TS_ENTRY,
  TS_IMPORT,
  TS_PACKAGE,
  isolatedDeclarations,
  lintNotes,
  lintTypeScript,
  noteOf,
  occurrences,
  runUpgrade,
  seed,
  withoutSpread,
} from './support/lint-config.ts';
import type { SeedOptions } from './support/lint-config.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, readFileText } from './support/project.ts';
import { sourceTree } from './support/upgrade-format.ts';

afterAll(cleanupProjects);

const SETUP: SeedOptions = { tools: ['eslint', TS_PACKAGE] };
const CREATED = noteOf('eslint', ESLINT_FILE, 'strict', 'created');
const EXTENSIONS: readonly string[] = ['js', 'mjs', 'ts', 'mts'];

const AC4 = `${ESLINT_IMPORT}
${TS_IMPORT}

export default [
  ${STRICT_SPREAD}
  ${TS_ENTRY}
];
`;
const ARRAY_BEFORE = `import path from 'node:path';
import process from 'node:process';

export default [
  { name: process.title + path.sep, rules: {} },
];
`;
const ARRAY_AFTER = `import path from 'node:path';
import process from 'node:process';
${ESLINT_IMPORT}
${TS_IMPORT}

export default [
  ${STRICT_SPREAD}
  ${TS_ENTRY}
  { name: process.title + path.sep, rules: {} },
];
`;
const DEFINE_BEFORE = `import { defineConfig } from 'eslint/config';

export default defineConfig([
  { rules: {} },
]);
`;
const DEFINE_AFTER = `import { defineConfig } from 'eslint/config';
${ESLINT_IMPORT}
${TS_IMPORT}

export default defineConfig([
  ${STRICT_SPREAD}
  ${TS_ENTRY}
  { rules: {} },
]);
`;

const PRINT_ONLY: readonly (readonly [string, string, string, string])[] = [
  ['OXP-13', 'eslint.config.js', 'module.exports = [\n  { rules: {} },\n];\n', 'module.exports'],
  ['OXP-13', 'eslint.config.cjs', 'module.exports = [\n  { rules: {} },\n];\n', '.cjs'],
  ['OXP-13', 'eslint.config.cts', 'export default [\n  { rules: {} },\n];\n', '.cts'],
  [
    'OXP-14',
    ESLINT_FILE,
    `${TS_IMPORT}\n\nexport default tseslint.config(\n  { rules: {} },\n);\n`,
    'tseslint.config',
  ],
  ['OXP-15', ESLINT_FILE, 'const base = [{ rules: {} }];\n\nexport default base;\n', ESLINT_FILE],
  [
    'OXP-15',
    ESLINT_FILE,
    'const base = { rules: {} };\n\nexport default { ...base };\n',
    ESLINT_FILE,
  ],
  [
    'OXP-16',
    ESLINT_FILE,
    "import betterEffect from './local-configs.ts';\n\nexport default [\n  ...betterEffect,\n  { rules: {} },\n];\n",
    'betterEffect',
  ],
];

const OTHER_PRESET =
  "import plugin from '@better-effect/lint';\n\nexport default [\n  ...plugin.configs.recommended,\n  { rules: {} },\n];\n";

const array = (...entries: readonly string[]): string =>
  `export default [\n${entries.map((entry) => `  ${entry}\n`).join('')}];\n`;
const moduleOf = (imports: readonly string[], body: string): string =>
  `${imports.join('\n')}\n\n${body}`;
const BOTH_IMPORTS = [ESLINT_IMPORT, TS_IMPORT];
const entry = (fields: string): string => `{ ${fields} },`;
const PARSER = 'languageOptions: { parser: tseslint.parser }';
const PLUGINS = "plugins: { '@typescript-eslint': tseslint.plugin }";
const RULES_ENTRY = '{ rules: {} },';

interface Completion {
  readonly label: string;
  readonly text: string;
  readonly added: readonly string[];
  readonly action: 'patched' | 'unchanged';
  readonly presets: string;
  readonly effectRemains: boolean;
}

const COMPLETIONS: readonly Completion[] = [
  {
    label: 'an aliased default import',
    text: moduleOf(["import be from '@better-effect/lint';"], array(RULES_ENTRY)),
    added: [TS_IMPORT, '...be.configs.strict,', TS_ENTRY],
    action: 'patched',
    presets: 'strict',
    effectRemains: false,
  },
  {
    label: 'the recommended spread under an alias',
    text: moduleOf(
      [ESLINT_IMPORT, "import ts from 'typescript-eslint';"],
      array(STRICT_SPREAD, '...ts.configs.recommended,'),
    ),
    added: [],
    action: 'unchanged',
    presets: 'strict',
    effectRemains: false,
  },
  {
    label: 'a complete preset with only the default TypeScript import',
    text: moduleOf(BOTH_IMPORTS, array(STRICT_SPREAD, RULES_ENTRY)),
    added: [TS_ENTRY],
    action: 'patched',
    presets: 'strict',
    effectRemains: false,
  },
  {
    label: 'the bracket key of migrate-from-effect',
    text: moduleOf(BOTH_IMPORTS, array(STRICT_SPREAD, MIGRATE_SPREAD, TS_ENTRY)),
    added: [],
    action: 'unchanged',
    presets: 'strict+migrate-from-effect',
    effectRemains: true,
  },
];

interface Unsafe {
  readonly label: string;
  readonly text: string;
  readonly tsconfig?: string;
}

const UNSAFE: readonly Unsafe[] = [
  {
    label: 'a namespace import of the preset package',
    text: moduleOf(["import * as betterEffect from '@better-effect/lint';"], array(RULES_ENTRY)),
  },
  {
    label: 'a namespace import of typescript-eslint',
    text: moduleOf(["import * as tseslint from 'typescript-eslint';"], array(RULES_ENTRY)),
  },
  {
    label: 'a type-only import on the preset binding',
    text: moduleOf(["import type betterEffect from '@better-effect/lint';"], array(RULES_ENTRY)),
  },
  { label: 'a type-only export', text: "export type { Config } from './types.ts';\n" },
  {
    label: 'a foreign tseslint binding',
    text: moduleOf(["import tseslint from './local-tseslint.ts';"], array(RULES_ENTRY)),
  },
  {
    label: 'a foreign defineConfig',
    text: moduleOf(
      ["import { defineConfig } from './define.ts';"],
      'export default defineConfig([\n  { rules: {} },\n]);\n',
    ),
  },
  {
    label: 'a computed preset key',
    text: moduleOf(
      BOTH_IMPORTS,
      `const tier = 'strict';\n\n${array('...betterEffect.configs[tier],')}`,
    ),
  },
  {
    label: 'an optional preset access',
    text: moduleOf(BOTH_IMPORTS, array('...betterEffect.configs?.strict,')),
  },
  {
    label: 'a conditional export',
    text: 'export default process.env.CI ? [] : [{ rules: {} }];\n',
  },
  { label: 'a parenthesized array', text: 'export default ([\n  { rules: {} },\n]);\n' },
  { label: 'a class as the export', text: 'export default class Config {}\n' },
  { label: 'a nested array', text: array('[{ rules: {} }],') },
  {
    label: 'an opaque spread',
    text: moduleOf(["import base from './base.ts';"], array('...base,')),
  },
  { label: 'two default exports', text: `${array(RULES_ENTRY)}${array(RULES_ENTRY)}` },
  {
    label: 'a parser with no plugin',
    text: moduleOf(BOTH_IMPORTS, array(entry(`files: ['**/*.ts'], ${PARSER}`))),
  },
  {
    label: 'a narrower file pattern',
    text: moduleOf(BOTH_IMPORTS, array(entry(`files: ['src/**/*.ts'], ${PARSER}, ${PLUGINS}`))),
  },
  {
    label: 'an ignore that hides files',
    text: moduleOf(
      BOTH_IMPORTS,
      array(entry(`files: ['**/*.ts'], ignores: ['src/**'], ${PARSER}, ${PLUGINS}`)),
    ),
  },
  {
    label: 'a repeated key',
    text: moduleOf(
      BOTH_IMPORTS,
      array(entry(`files: ['**/*.ts'], ${PARSER}, ${PLUGINS}, plugins: {}`)),
    ),
  },
  {
    label: 'a user rule that conflicts with the off entry',
    text: moduleOf(
      BOTH_IMPORTS,
      array(STRICT_SPREAD, TS_ENTRY, entry(`rules: { '${OFF_RULE}': 'error' }`)),
    ),
    tsconfig: isolatedDeclarations(),
  },
];

const FOREIGN = moduleOf(
  [...BOTH_IMPORTS, "import other from './other-ts-plugin.ts';"],
  array("{ plugins: { '@typescript-eslint': other } },"),
);

interface EngineRow {
  readonly label: string;
  readonly config: string | undefined;
  readonly effectRemains: boolean;
  readonly support: number;
}

const ENGINE_ROWS: readonly EngineRow[] = [
  { label: 'no config', config: undefined, effectRemains: false, support: 1 },
  { label: 'a plain array', config: ARRAY_BEFORE, effectRemains: false, support: 1 },
  { label: 'a defineConfig array', config: DEFINE_BEFORE, effectRemains: false, support: 1 },
  { label: 'an array with Effect left', config: ARRAY_BEFORE, effectRemains: true, support: 1 },
  {
    label: 'the recommended spread',
    config: moduleOf([TS_IMPORT], array('...tseslint.configs.recommended,')),
    effectRemains: false,
    support: 0,
  },
];

async function engineOutcome(row: EngineRow): Promise<unknown> {
  const files = row.config === undefined ? {} : { [ESLINT_FILE]: row.config };
  const dir = await seed(files, { ...SETUP, effectRemains: row.effectRemains });
  await runUpgrade(dir);
  const written = (await sourceTree(dir)).get(ESLINT_FILE) ?? '';
  const linted = await lintTypeScript(written);
  const { notes } = await runUpgrade(dir);
  const presets = row.effectRemains ? 'strict+migrate-from-effect' : 'strict';
  return {
    label: row.label,
    ...linted,
    strict: occurrences(written, STRICT_SPREAD),
    migrate: occurrences(written, MIGRATE_SPREAD),
    imports: occurrences(written, ESLINT_IMPORT),
    typescriptImports: occurrences(written, TS_IMPORT),
    support: occurrences(written, TS_ENTRY),
    retried: lintNotes(notes).includes(noteOf('eslint', ESLINT_FILE, presets, 'unchanged')),
    stable: (await sourceTree(dir)).get(ESLINT_FILE) === written,
  };
}

function withoutSpreads(text: string, lines: readonly string[]): string {
  let rest = text;
  for (const line of lines) rest = withoutSpread(rest, line);
  return rest;
}

async function completionOutcome(row: Completion): Promise<unknown> {
  const dir = await seed(
    { [ESLINT_FILE]: row.text },
    { ...SETUP, effectRemains: row.effectRemains },
  );
  const first = await runUpgrade(dir);
  const written = await readFileText(dir, ESLINT_FILE);
  await runUpgrade(dir);
  return {
    label: row.label,
    notes: lintNotes(first.notes),
    added: row.added.map((line) => occurrences(written, line)),
    rest: withoutSpreads(written, row.added),
    stable: (await readFileText(dir, ESLINT_FILE)) === written,
  };
}

async function unsafeOutcome(row: Unsafe): Promise<unknown> {
  const tsconfig = row.tsconfig === undefined ? {} : { tsconfig: row.tsconfig };
  const dir = await seed({ [ESLINT_FILE]: row.text }, { ...SETUP, ...tsconfig });
  const { code, notes } = await runUpgrade(dir);
  return {
    label: row.label,
    code,
    kept: (await readFileText(dir, ESLINT_FILE)) === row.text,
    notes: lintNotes(notes),
  };
}

describe('[upgrade-lint-config] the ESLint flat config', () => {
  it(
    '[OXP-10] a project with eslint and no config gets the exact eslint.config.mjs and no oxlint config',
    async () => {
      const dir = await seed({}, SETUP);
      const { notes } = await runUpgrade(dir);
      const tree = await sourceTree(dir);
      expect(tree.get(ESLINT_FILE)).toBe(AC4);
      expect(tree.has(OXLINT_FILE)).toBe(false);
      expect(lintNotes(notes)).toStrictEqual([CREATED]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const extension of EXTENSIONS) {
    it(
      `[OXP-11] export default [ in eslint.config.${extension} gets the imports after the last import and the two entries first`,
      async () => {
        const file = `eslint.config.${extension}`;
        const dir = await seed({ [file]: ARRAY_BEFORE }, SETUP);
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(ARRAY_AFTER);
        expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', file, 'strict', 'patched')]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );

    it(
      `[OXP-12] export default defineConfig([ in eslint.config.${extension} gets the same insertions`,
      async () => {
        const file = `eslint.config.${extension}`;
        const dir = await seed({ [file]: DEFINE_BEFORE }, SETUP);
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(DEFINE_AFTER);
        expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', file, 'strict', 'patched')]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [id, file, text, named] of PRINT_ONLY) {
    it(
      `[${id}] ${file} that holds ${JSON.stringify(text.split('\n').find((line) => line.startsWith('export') || line.startsWith('module')))} is left alone and the notes print the setup`,
      async () => {
        const dir = await seed({ [file]: text }, SETUP);
        const { code, notes } = await runUpgrade(dir);
        expect(code).toBe(0);
        expect(await readFileText(dir, file)).toBe(text);
        expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', file, 'strict', 'print')]);
        expect(notes.some((note) => note.includes(ESLINT_IMPORT))).toBe(true);
        expect(notes.some((note) => note.includes(STRICT_SPREAD))).toBe(true);
        expect(notes.some((note) => note.includes(named))).toBe(true);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-17] a config that uses a better-effect preset outside strict and migrate-from-effect is left alone and the notes hold the line to replace with the same binding',
    async () => {
      const dir = await seed({ [ESLINT_FILE]: OTHER_PRESET }, SETUP);
      const { notes } = await runUpgrade(dir);
      expect(await readFileText(dir, ESLINT_FILE)).toBe(OTHER_PRESET);
      expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', ESLINT_FILE, 'strict', 'print')]);
      expect(notes.some((note) => note.includes('recommended'))).toBe(true);
      expect(notes.some((note) => note.includes('...plugin.configs.strict,'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-2066-4] each provable setup is completed once and stays stable, and each unprovable one is kept and printed',
    async () => {
      const completed = await Promise.all(COMPLETIONS.map(async (row) => completionOutcome(row)));
      const printed = await Promise.all(UNSAFE.map(async (row) => unsafeOutcome(row)));
      expect(completed).toStrictEqual(
        COMPLETIONS.map((row) => ({
          label: row.label,
          notes: [noteOf('eslint', ESLINT_FILE, row.presets, row.action)],
          added: row.added.map(() => 1),
          rest: row.text,
          stable: true,
        })),
      );
      expect(printed).toStrictEqual(
        UNSAFE.map((row) => ({
          label: row.label,
          code: 0,
          kept: true,
          notes: [noteOf('eslint', ESLINT_FILE, 'strict', 'print')],
        })),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-2066-8] each written config makes ESLint report the namespace with no fatal error and a second upgrade keeps it',
    async () => {
      const outcomes = await Promise.all(ENGINE_ROWS.map(async (row) => engineOutcome(row)));
      expect(outcomes).toStrictEqual(
        ENGINE_ROWS.map((row) => ({
          label: row.label,
          code: 1,
          namespace: [NAMESPACE_RULE],
          fatal: 0,
          strict: 1,
          migrate: row.effectRemains ? 1 : 0,
          imports: 1,
          typescriptImports: 1,
          support: row.support,
          retried: true,
          stable: true,
        })),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-2066-9] a foreign @typescript-eslint plugin is kept and the notes say to reconcile the key before the entry',
    async () => {
      const dir = await seed({ [ESLINT_FILE]: FOREIGN }, SETUP);
      const { notes } = await runUpgrade(dir);
      expect(await readFileText(dir, ESLINT_FILE)).toBe(FOREIGN);
      expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', ESLINT_FILE, 'strict', 'print')]);
      expect(notes.some((note) => note.includes(TS_ENTRY))).toBe(true);
      expect(
        notes.some((note) => note.includes('reconcile') && note.includes('@typescript-eslint')),
      ).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

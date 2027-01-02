import { panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  ESLINT_FILE,
  ESLINT_IMPORT,
  ESLINT_STRICT_CREATED,
  MIGRATE_SPREAD,
  NAMESPACE_RULE,
  OFF_RULE,
  OXLINT_FILE,
  STRICT_SPREAD,
  TS_ENTRY,
  TS_IMPORT,
  TS_PACKAGE,
  isolatedDeclarations,
  leftOutLine,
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

const PRINT_ONLY: readonly (readonly [string, string, string, string, boolean?, string?])[] = [
  ['OXP-13', 'eslint.config.js', 'module.exports = [\n  { rules: {} },\n];\n', 'module.exports'],
  ['OXP-13', 'eslint.config.cjs', 'module.exports = [\n  { rules: {} },\n];\n', 'module.exports'],
  ['OXP-13', 'eslint.config.cts', 'export default [\n  { rules: {} },\n];\n', 'export default'],
  [
    'OXP-14',
    ESLINT_FILE,
    `${TS_IMPORT}\n\nexport default tseslint.config(\n  { rules: {} },\n);\n`,
    'tseslint.config',
  ],
  [
    'OXP-15',
    ESLINT_FILE,
    'const base = [{ rules: {} }];\n\nexport default base;\n',
    'export default base',
  ],
  [
    'OXP-15',
    ESLINT_FILE,
    'const base = { rules: {} };\n\nexport default { ...base };\n',
    'export default { ...base }',
  ],
  [
    'OXP-16',
    ESLINT_FILE,
    "import betterEffect from './local-configs.ts';\n\nexport default [\n  ...betterEffect,\n  { rules: {} },\n];\n",
    "import betterEffect from './local-configs.ts'",
  ],
  [
    'OXP-15',
    ESLINT_FILE,
    `${ESLINT_IMPORT}\n${TS_IMPORT}\n\nexport default [\n  ${STRICT_SPREAD}\n  ${TS_ENTRY}\n  { rules: { '${OFF_RULE}': 'error' } },\n];\n`,
    `'${OFF_RULE}': 'error'`,
    true,
    isolatedDeclarations(),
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
const TS_ALIAS_ENTRY =
  "{ files: ['**/*.ts'], languageOptions: { parser: ts.parser }, plugins: { '@typescript-eslint': ts.plugin } },";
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
    label: 'a safe export with an unrelated nested array',
    text: moduleOf(BOTH_IMPORTS, array("{ name: 'nested', settings: { values: [1, 2] } },")),
    added: [STRICT_SPREAD, TS_ENTRY],
    action: 'patched',
    presets: 'strict',
    effectRemains: false,
  },
  {
    label: 'a missing registration that reuses the TypeScript alias',
    text: moduleOf([ESLINT_IMPORT, "import ts from 'typescript-eslint';"], array(RULES_ENTRY)),
    added: [STRICT_SPREAD, TS_ALIAS_ENTRY],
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
  readonly cause: string;
  readonly explanation?: RegExp;
  readonly registration?: true;
  readonly explanationOnly?: true;
  readonly tsconfig?: string;
}

const UNSAFE: readonly Unsafe[] = [
  {
    label: 'a namespace import of the preset package',
    text: moduleOf(["import * as betterEffect from '@better-effect/lint';"], array(RULES_ENTRY)),
    cause: 'import * as betterEffect',
  },
  {
    label: 'a namespace import of typescript-eslint',
    text: moduleOf(["import * as tseslint from 'typescript-eslint';"], array(RULES_ENTRY)),
    cause: 'import * as tseslint',
  },
  {
    label: 'a type-only import on the preset binding',
    text: moduleOf(["import type betterEffect from '@better-effect/lint';"], array(RULES_ENTRY)),
    cause: 'import type betterEffect',
  },
  {
    label: 'a type-only export',
    text: "export type { Config } from './types.ts';\n",
    cause: 'export type { Config }',
  },
  {
    label: 'a foreign tseslint binding',
    text: moduleOf(["import tseslint from './local-tseslint.ts';"], array(RULES_ENTRY)),
    cause: "import tseslint from './local-tseslint.ts'",
    explanation: /foreign|unsupported/iu,
  },
  {
    label: 'a foreign defineConfig',
    text: moduleOf(
      ["import { defineConfig } from './define.ts';"],
      'export default defineConfig([\n  { rules: {} },\n]);\n',
    ),
    cause: "from './define.ts'",
  },
  {
    label: 'a computed preset key',
    text: moduleOf(
      BOTH_IMPORTS,
      `const tier = 'strict';\n\n${array('...betterEffect.configs[tier],')}`,
    ),
    cause: 'betterEffect.configs[tier]',
    explanation: /computed|dynamic|cannot determine/iu,
  },
  {
    label: 'an optional preset access',
    text: moduleOf(BOTH_IMPORTS, array('...betterEffect.configs?.strict,')),
    cause: 'configs?.strict',
  },
  {
    label: 'a conditional export',
    text: 'export default process.env.CI ? [] : [{ rules: {} }];\n',
    cause: 'process.env.CI ?',
  },
  {
    label: 'a parenthesized array',
    text: 'export default ([\n  { rules: {} },\n]);\n',
    cause: 'export default ([',
    explanation: /parenthes|literal export/iu,
    explanationOnly: true,
  },
  {
    label: 'a class as the export',
    text: 'export default class Config {}\n',
    cause: 'class Config',
  },
  {
    label: 'a nested array',
    text: array('[{ rules: {} }],'),
    cause: '[{ rules: {} }]',
    explanation: /nested|inner array|array inside/iu,
    explanationOnly: true,
  },
  {
    label: 'an opaque spread',
    text: moduleOf(["import base from './base.ts';"], array('...base,')),
    cause: '...base',
  },
  {
    label: 'two default exports',
    text: `${array(RULES_ENTRY)}${array(RULES_ENTRY)}`,
    cause: 'export default',
    explanation:
      /two default|duplicate default|multiple exports|second default|more than one|twice/iu,
    explanationOnly: true,
  },
  {
    label: 'a parser with no plugin',
    text: moduleOf(BOTH_IMPORTS, array(entry(`files: ['**/*.ts'], ${PARSER}`))),
    cause: 'parser: tseslint.parser',
    registration: true,
    explanationOnly: true,
  },
  {
    label: 'a correctly bound plugin with no parser',
    text: moduleOf(BOTH_IMPORTS, array(entry(`files: ['**/*.ts'], ${PLUGINS}`))),
    cause: 'tseslint.plugin',
    registration: true,
    explanationOnly: true,
  },
  {
    label: 'a valid plugin beside a conflicting parser',
    text: moduleOf(
      [...BOTH_IMPORTS, "import otherParser from './other-parser.ts';"],
      array(entry(`files: ['**/*.ts'], languageOptions: { parser: otherParser }, ${PLUGINS}`)),
    ),
    cause: 'parser: otherParser',
    registration: true,
  },
  {
    label: 'an opaque parser registration',
    text: moduleOf(BOTH_IMPORTS, array(entry(`files: ['**/*.ts'], languageOptions: unknownSetup`))),
    cause: 'languageOptions: unknownSetup',
    registration: true,
  },
  {
    label: 'a shadowed helper binding',
    text: moduleOf(
      BOTH_IMPORTS,
      `function defineConfig(value) { return value; }\n\nexport default defineConfig([\n  { rules: {} },\n]);\n`,
    ),
    cause: 'function defineConfig',
  },
  {
    label: 'a narrower file pattern',
    text: moduleOf(BOTH_IMPORTS, array(entry(`files: ['src/**/*.ts'], ${PARSER}, ${PLUGINS}`))),
    cause: "files: ['src/**/*.ts']",
    registration: true,
  },
  {
    label: 'an ignore that hides files',
    text: moduleOf(
      BOTH_IMPORTS,
      array(entry(`files: ['**/*.ts'], ignores: ['src/**'], ${PARSER}, ${PLUGINS}`)),
    ),
    cause: "ignores: ['src/**']",
    registration: true,
  },
  {
    label: 'a repeated key',
    text: moduleOf(
      BOTH_IMPORTS,
      array(entry(`files: ['**/*.ts'], ${PARSER}, ${PLUGINS}, plugins: {}`)),
    ),
    cause: 'plugins: {}',
    registration: true,
  },
  {
    label: 'a user rule that conflicts with the off entry',
    text: moduleOf(
      BOTH_IMPORTS,
      array(STRICT_SPREAD, TS_ENTRY, entry(`rules: { '${OFF_RULE}': 'error' }`)),
    ),
    cause: `'${OFF_RULE}': 'error'`,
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
  const tree = await sourceTree(dir);
  const written = tree.get(ESLINT_FILE) ?? '';
  const linted = await lintTypeScript(written);
  const { notes } = await runUpgrade(dir);
  const presets = row.effectRemains ? 'strict+migrate-from-effect' : 'strict';
  let ordered: boolean;
  if (row.effectRemains) {
    ordered =
      written.indexOf(STRICT_SPREAD) < written.indexOf(MIGRATE_SPREAD) &&
      written.indexOf(MIGRATE_SPREAD) < written.indexOf(TS_ENTRY);
  } else if (row.support === 0) {
    ordered =
      written.indexOf(STRICT_SPREAD) < written.indexOf('...tseslint.configs.recommended,') &&
      !written.includes(MIGRATE_SPREAD);
  } else {
    ordered =
      written.indexOf(STRICT_SPREAD) < written.indexOf(TS_ENTRY) &&
      !written.includes(MIGRATE_SPREAD);
  }
  return {
    label: row.label,
    ...linted,
    strict: occurrences(written, STRICT_SPREAD),
    migrate: occurrences(written, MIGRATE_SPREAD),
    imports: occurrences(written, ESLINT_IMPORT),
    typescriptImports: occurrences(written, TS_IMPORT),
    support: occurrences(written, TS_ENTRY),
    recommended: occurrences(written, '...tseslint.configs.recommended,'),
    ordered,
    rootConfigs: [...tree.keys()]
      .filter((path) =>
        [
          'eslint.config.js',
          'eslint.config.mjs',
          'eslint.config.cjs',
          'eslint.config.ts',
          'eslint.config.mts',
          'eslint.config.cts',
          OXLINT_FILE,
        ].includes(path),
      )
      .toSorted(),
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

interface UnsafeOutcome {
  readonly label: string;
  readonly code: number;
  readonly kept: boolean;
  readonly notes: readonly string[];
  readonly guidance: string;
}

async function unsafeOutcome(row: Unsafe): Promise<UnsafeOutcome> {
  const tsconfig = row.tsconfig === undefined ? {} : { tsconfig: row.tsconfig };
  const dir = await seed({ [ESLINT_FILE]: row.text }, { ...SETUP, ...tsconfig });
  const { code, notes } = await runUpgrade(dir);
  return {
    label: row.label,
    code,
    kept: (await readFileText(dir, ESLINT_FILE)) === row.text,
    notes: lintNotes(notes),
    guidance: notes.filter((note) => !note.startsWith('lint-config: ')).join('\n'),
  };
}

describe('[upgrade-lint-config] the ESLint flat config', () => {
  it(
    '[OXP-10] a project with eslint and no config gets the exact eslint.config.mjs and no oxlint config',
    async () => {
      const dir = await seed({}, SETUP);
      const { notes } = await runUpgrade(dir);
      const tree = await sourceTree(dir);
      expect(tree.get(ESLINT_FILE)).toBe(ESLINT_STRICT_CREATED);
      expect(tree.has(OXLINT_FILE)).toBe(false);
      expect(
        [...tree.keys()].filter((path) => path.startsWith('eslint.config.')).toSorted(),
      ).toStrictEqual([ESLINT_FILE]);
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

  for (const [id, file, text, cause, effectRemains = false, tsconfig] of PRINT_ONLY) {
    it(
      `[${id}] ${file} that holds ${JSON.stringify(text.split('\n').find((line) => line.startsWith('export') || line.startsWith('module')))} is left alone and the notes print the setup`,
      async () => {
        const dir = await seed(
          { [file]: text },
          { ...SETUP, effectRemains, ...(tsconfig === undefined ? {} : { tsconfig }) },
        );
        const { code, notes } = await runUpgrade(dir);
        expect(code).toBe(0);
        expect(await readFileText(dir, file)).toBe(text);
        const presets = effectRemains ? 'strict+migrate-from-effect' : 'strict';
        expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', file, presets, 'print')]);
        const guidance = notes.filter((note) => !note.startsWith('lint-config: ')).join('\n');
        expect(guidance).toContain(file);
        expect(guidance).toContain(cause);
        const causeLine = text.split('\n').findIndex((line) => line.includes(cause)) + 1;
        expect(causeLine).toBeGreaterThan(0);
        expect(guidance).toMatch(new RegExp(String.raw`lines? ${causeLine}\b`, 'u'));
        if (file.endsWith('.cts')) expect(guidance).toMatch(/commonjs/iu);
        expect(guidance).toContain(ESLINT_IMPORT);
        expect(guidance).toContain(TS_IMPORT);
        expect(guidance).toContain(STRICT_SPREAD);
        expect(guidance).toContain(TS_ENTRY);
        expect(guidance).toContain(PARSER);
        expect(guidance).toContain(PLUGINS);
        if (effectRemains) {
          expect(guidance).toContain(MIGRATE_SPREAD);
          expect(guidance).toContain(`'${OFF_RULE}': 'off'`);
        }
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
      expect(
        notes.some(
          (note) =>
            note.includes('...plugin.configs.recommended,') &&
            note.includes('...plugin.configs.strict,'),
        ),
      ).toBe(true);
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
      expect(
        printed.map(({ label, code, kept, notes }) => ({ label, code, kept, notes })),
      ).toStrictEqual(
        UNSAFE.map((row) => ({
          label: row.label,
          code: 0,
          kept: true,
          notes: [noteOf('eslint', ESLINT_FILE, 'strict', 'print')],
        })),
      );
      for (const result of printed) {
        const row = UNSAFE.find((item) => item.label === result.label);
        if (row === undefined) panic(new Error(`unsafe fixture is missing: ${result.label}`));
        expect(result.guidance).toContain(ESLINT_FILE);
        expect(result.guidance).toContain(ESLINT_IMPORT);
        expect(result.guidance).toContain(TS_IMPORT);
        expect(result.guidance).toContain(STRICT_SPREAD);
        expect(result.guidance).toContain(TS_ENTRY);
        expect(result.guidance).toContain(PARSER);
        expect(result.guidance).toContain(PLUGINS);
        const causeLines = row.text
          .split('\n')
          .flatMap((line, index) => (line.includes(row.cause) ? [index + 1] : []));
        expect(causeLines.length).toBeGreaterThan(0);
        expect(result.guidance).toMatch(
          new RegExp(String.raw`lines? (?:${causeLines.join('|')})\b`, 'u'),
        );
        if (row.explanationOnly !== true) expect(result.guidance).toContain(row.cause);
        if (row.explanation !== undefined) expect(result.guidance).toMatch(row.explanation);
        if (row.registration === true) {
          expect(result.guidance).toMatch(/existing|partial|missing/iu);
          expect(result.guidance).toMatch(
            /(?:without|do not|don't) (?:add(?:ing)?|defin(?:e|ing)|register(?:ing)?).*(?:twice|second|another)/iu,
          );
        }
      }
      const conflicting = UNSAFE.find(
        (row) => row.label === 'a user rule that conflicts with the off entry',
      );
      if (conflicting === undefined) panic(new Error('conflicting rule fixture is missing'));
      const conflictDir = await seed(
        { [ESLINT_FILE]: conflicting.text },
        { ...SETUP, tsconfig: isolatedDeclarations() },
      );
      const conflictResult = await runUpgrade(conflictDir);
      const conflictGuidance = conflictResult.notes
        .filter((note) => !note.startsWith('lint-config: '))
        .join('\n');
      expect(conflictGuidance).toContain(OFF_RULE);
      expect(conflictGuidance).toContain(`'${OFF_RULE}': 'off'`);
      expect(conflictGuidance).toContain(leftOutLine());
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
          recommended: row.support === 0 ? 1 : 0,
          ordered: true,
          rootConfigs: [ESLINT_FILE],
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
      expect(notes.some((note) => note.includes(TS_IMPORT))).toBe(true);
      expect(notes.some((note) => note.includes(STRICT_SPREAD))).toBe(true);
      expect(notes.some((note) => note.includes(TS_ENTRY))).toBe(true);
      const foreignImportLine =
        FOREIGN.split('\n').findIndex((line) => line.includes('other-ts-plugin.ts')) + 1;
      const foreignRegistrationLine =
        FOREIGN.split('\n').findIndex((line) => line.includes("'@typescript-eslint': other")) + 1;
      expect(foreignImportLine).toBeGreaterThan(0);
      expect(foreignRegistrationLine).toBeGreaterThan(0);
      expect(
        notes.some((note) =>
          new RegExp(
            String.raw`lines? (?:${foreignImportLine}|${foreignRegistrationLine})\b`,
            'u',
          ).test(note),
        ),
      ).toBe(true);
      expect(
        notes.some((note) => note.includes('reconcile') && note.includes('@typescript-eslint')),
      ).toBe(true);
      expect(
        notes.some((note) =>
          /(?:without|do not|don't) (?:add(?:ing)?|defin(?:e|ing)|register(?:ing)?).*(?:twice|second|another)/iu.test(
            note,
          ),
        ),
      ).toBe(true);
      expect(
        notes.some(
          (note) =>
            note.includes('@typescript-eslint') &&
            note.includes('existing') &&
            note.includes('replace') &&
            note.includes(TS_ENTRY),
        ),
      ).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-2066-12] competing flat config files are both preserved and named in ambiguity guidance',
    async () => {
      const first = moduleOf(BOTH_IMPORTS, array(RULES_ENTRY));
      const second = moduleOf(BOTH_IMPORTS, array("{ name: 'second', rules: {} },"));
      const dir = await seed({ [ESLINT_FILE]: first, 'eslint.config.ts': second }, SETUP);
      const { notes } = await runUpgrade(dir);
      expect(await readFileText(dir, ESLINT_FILE)).toBe(first);
      expect(await readFileText(dir, 'eslint.config.ts')).toBe(second);
      expect(lintNotes(notes).toSorted()).toStrictEqual([
        noteOf('eslint', ESLINT_FILE, 'strict', 'print'),
        noteOf('eslint', 'eslint.config.ts', 'strict', 'print'),
      ]);
      const guidance = notes.filter((note) => !note.startsWith('lint-config: ')).join('\n');
      expect(guidance).toContain(ESLINT_FILE);
      expect(guidance).toContain('eslint.config.ts');
      expect(guidance).toContain('ambiguous');
      expect(guidance).toContain(ESLINT_IMPORT);
      expect(guidance).toContain(TS_IMPORT);
      expect(guidance).toContain(STRICT_SPREAD);
      expect(guidance).toContain(TS_ENTRY);
      expect(guidance).toContain(PARSER);
      expect(guidance).toContain(PLUGINS);
      expect(guidance).toContain('replace');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-2066-13] a no-import config keeps its shebang, directive and trailing comment around inserted setup',
    async () => {
      const text =
        "#!/usr/bin/env node\n'use strict';\n// preserve trailing note\nexport default [];\n";
      const dir = await seed({ [ESLINT_FILE]: text }, SETUP);
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, ESLINT_FILE);
      expect(patched).toBe(
        `#!/usr/bin/env node\n'use strict';\n${ESLINT_IMPORT}\n${TS_IMPORT}\n\n// preserve trailing note\nexport default [\n  ${STRICT_SPREAD}\n  ${TS_ENTRY}\n];\n`,
      );
      expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', ESLINT_FILE, 'strict', 'patched')]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

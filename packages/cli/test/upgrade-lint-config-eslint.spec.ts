import { afterAll, describe, expect, it } from '@rstest/core';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, readFileText } from './support/project.ts';
import {
  ESLINT_IMPORT,
  OXLINT_FILE,
  STRICT_SPREAD,
  lintNotes,
  noteOf,
  runUpgrade,
  seed,
  sourceTree,
} from './support/lint-config.ts';

afterAll(cleanupProjects);

const ESLINT = ['eslint'] as const;
const CREATED = noteOf('eslint', 'eslint.config.mjs', 'strict', 'created');
const EXTENSIONS: readonly string[] = ['js', 'mjs', 'ts', 'mts'];

const ARRAY_BEFORE = `import js from '@eslint/js';
import globals from 'globals';

export default [
  { rules: {} },
];
`;
const ARRAY_AFTER = `import js from '@eslint/js';
import globals from 'globals';
${ESLINT_IMPORT}

export default [${STRICT_SPREAD}
  { rules: {} },
];
`;
const DEFINE_BEFORE = `import { defineConfig } from 'eslint/config';

export default defineConfig([
  { rules: {} },
]);
`;
const DEFINE_AFTER = `import { defineConfig } from 'eslint/config';
${ESLINT_IMPORT}

export default defineConfig([${STRICT_SPREAD}
  { rules: {} },
]);
`;

const PRINT_ONLY: readonly (readonly [string, string, string])[] = [
  ['OXP-13', 'eslint.config.js', 'module.exports = [\n  { rules: {} },\n];\n'],
  ['OXP-13', 'eslint.config.cjs', 'module.exports = [\n  { rules: {} },\n];\n'],
  ['OXP-13', 'eslint.config.cts', 'export default [\n  { rules: {} },\n];\n'],
  [
    'OXP-14',
    'eslint.config.mjs',
    "import tseslint from 'typescript-eslint';\n\nexport default tseslint.config(\n  { rules: {} },\n);\n",
  ],
  ['OXP-15', 'eslint.config.mjs', 'const base = [{ rules: {} }];\n\nexport default base;\n'],
  ['OXP-15', 'eslint.config.mjs', 'const base = { rules: {} };\n\nexport default { ...base };\n'],
  [
    'OXP-16',
    'eslint.config.mjs',
    "import { configs as betterEffectConfigs } from './local-configs.ts';\n\nexport default [\n  ...betterEffectConfigs.base,\n  { rules: {} },\n];\n",
  ],
];

const OTHER_PRESET =
  "import { configs } from '@better-effect/lint';\n\nexport default [\n  ...configs.recommended,\n  { rules: {} },\n];\n";

describe('[upgrade-lint-config] the ESLint flat config', () => {
  it(
    '[OXP-10] a project with eslint and no config gets a created eslint.config.mjs and no oxlint config',
    async () => {
      const dir = await seed({}, { tools: ESLINT });
      const { notes } = await runUpgrade(dir);
      const tree = await sourceTree(dir);
      const created = tree.get('eslint.config.mjs') ?? '';
      expect(created).toContain(ESLINT_IMPORT);
      expect(created).toContain(STRICT_SPREAD);
      expect(tree.has(OXLINT_FILE)).toBe(false);
      expect(lintNotes(notes)).toContain(CREATED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const extension of EXTENSIONS) {
    it(
      `[OXP-11] export default [ in eslint.config.${extension} gets the import after the last import and the spread as the first element`,
      async () => {
        const file = `eslint.config.${extension}`;
        const dir = await seed({ [file]: ARRAY_BEFORE });
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(ARRAY_AFTER);
        expect(lintNotes(notes)).toContain(noteOf('eslint', file, 'strict', 'patched'));
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );

    it(
      `[OXP-12] export default defineConfig([ in eslint.config.${extension} gets the same two insertions`,
      async () => {
        const file = `eslint.config.${extension}`;
        const dir = await seed({ [file]: DEFINE_BEFORE });
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(DEFINE_AFTER);
        expect(lintNotes(notes)).toContain(noteOf('eslint', file, 'strict', 'patched'));
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [id, file, text] of PRINT_ONLY) {
    it(
      `[${id}] ${file} that holds ${JSON.stringify(text.split('\n').find((line) => line.startsWith('export') || line.startsWith('module')))} is left alone and the notes print both lines`,
      async () => {
        const dir = await seed({ [file]: text });
        const { code, notes } = await runUpgrade(dir);
        expect(code).toBe(0);
        expect(await readFileText(dir, file)).toBe(text);
        expect(lintNotes(notes)).toContain(noteOf('eslint', file, 'strict', 'print'));
        expect(notes.some((note) => note.includes(ESLINT_IMPORT))).toBe(true);
        expect(notes.some((note) => note.includes(STRICT_SPREAD))).toBe(true);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-17] a config that uses a better-effect preset outside strict and migrate-from-effect is left alone and the notes hold the line to replace',
    async () => {
      const dir = await seed({ 'eslint.config.mjs': OTHER_PRESET });
      const { notes } = await runUpgrade(dir);
      expect(await readFileText(dir, 'eslint.config.mjs')).toBe(OTHER_PRESET);
      expect(lintNotes(notes)).toContain(noteOf('eslint', 'eslint.config.mjs', 'strict', 'print'));
      expect(notes.some((note) => note.includes('recommended'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

import { afterAll, describe, expect, it } from '@rstest/core';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, readFileText } from './support/project.ts';
import {
  OXLINT_FILE,
  OXLINT_LINE,
  RECOMMENDED_PATH,
  STRICT_PATH,
  lintNotes,
  noteOf,
  runUpgrade,
  seed,
  sourceTree,
  withoutEntry,
} from './support/lint-config.ts';
import { hasFields, isListOf, isString, readJson } from './support/json-read.ts';

afterAll(cleanupProjects);

const CREATED = noteOf('oxlint', OXLINT_FILE, 'strict', 'created');
const PATCHED = noteOf('oxlint', OXLINT_FILE, 'strict', 'patched');
const UNCHANGED = noteOf('oxlint', OXLINT_FILE, 'strict', 'unchanged');
const PRINTED = noteOf('oxlint', OXLINT_FILE, 'strict', 'print');
const isExtends = hasFields({ extends: isListOf(isString) });

const WITH_COMMENTS = `{
  // keep this note
  "extends": [
    "./base.json"
  ],
  "rules": {}
}
`;
const NO_EXTENDS = `{
  "rules": {
    "no-console": "warn"
  }
}
`;
const NOT_STRING_LISTS: readonly (readonly [string, string])[] = [
  ['a string', '{ "extends": "./base.json" }\n'],
  ['a list with a number', '{ "extends": ["./base.json", 1] }\n'],
];
const EXTENDS_STRICT = `{
  "extends": ["${STRICT_PATH}"]
}
`;

describe('[upgrade-lint-config] the oxlint config', () => {
  it(
    '[OXP-02] a project with the package and no lint config gets a created .oxlintrc.json that extends strict',
    async () => {
      const dir = await seed();
      const { code, notes } = await runUpgrade(dir);
      const created = readJson(await readFileText(dir, OXLINT_FILE), isExtends, OXLINT_FILE);
      expect(code).toBe(0);
      expect(created.extends).toEqual([STRICT_PATH]);
      expect(lintNotes(notes)).toContain(CREATED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-03] a second run writes nothing and the notes say unchanged',
    async () => {
      const dir = await seed();
      await runUpgrade(dir);
      const first = await sourceTree(dir);
      const { notes } = await runUpgrade(dir);
      expect(await sourceTree(dir)).toEqual(first);
      expect(lintNotes(notes)).toContain(UNCHANGED);
      expect(lintNotes(notes)).not.toContain(CREATED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-04] a config with comments and an extends array gets one appended entry and keeps every other byte',
    async () => {
      const dir = await seed({ [OXLINT_FILE]: WITH_COMMENTS });
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, OXLINT_FILE);
      expect(patched).toContain(`"${STRICT_PATH}"`);
      expect(withoutEntry(patched, STRICT_PATH)).toBe(WITH_COMMENTS);
      expect(lintNotes(notes)).toContain(PATCHED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-05] a config with no extends gets one inserted property and keeps every original line',
    async () => {
      const dir = await seed({ [OXLINT_FILE]: NO_EXTENDS });
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, OXLINT_FILE);
      const lines = patched.split('\n').map((line) => line.trim());
      for (const line of NO_EXTENDS.split('\n')) expect(lines).toContain(line.trim());
      expect(readJson(patched, isExtends, OXLINT_FILE).extends).toEqual([STRICT_PATH]);
      expect(lintNotes(notes)).toContain(PATCHED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-06] a config that already extends strict is not written',
    async () => {
      const dir = await seed({ [OXLINT_FILE]: EXTENDS_STRICT });
      const { notes } = await runUpgrade(dir);
      expect(await readFileText(dir, OXLINT_FILE)).toBe(EXTENDS_STRICT);
      expect(lintNotes(notes)).toContain(UNCHANGED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-07] a config that does not parse is left alone and the notes hold the line to add',
    async () => {
      const broken = '{ "extends": [\n';
      const dir = await seed({ [OXLINT_FILE]: broken });
      const { code, notes } = await runUpgrade(dir);
      expect(code).toBe(0);
      expect(await readFileText(dir, OXLINT_FILE)).toBe(broken);
      expect(lintNotes(notes)).toContain(PRINTED);
      expect(notes.some((note) => note.includes(OXLINT_LINE))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [label, text] of NOT_STRING_LISTS) {
    it(
      `[OXP-08] an extends that is not an array of strings (${label}) is left alone and the notes hold the line to add`,
      async () => {
        const dir = await seed({ [OXLINT_FILE]: text });
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, OXLINT_FILE)).toBe(text);
        expect(lintNotes(notes)).toContain(PRINTED);
        expect(notes.some((note) => note.includes(OXLINT_LINE))).toBe(true);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-09] a config that extends a better-effect preset outside strict and migrate-from-effect is left alone and the notes hold the line to replace',
    async () => {
      const text = `{ "extends": ["${RECOMMENDED_PATH}"] }\n`;
      const dir = await seed({ [OXLINT_FILE]: text });
      const { notes } = await runUpgrade(dir);
      expect(await readFileText(dir, OXLINT_FILE)).toBe(text);
      expect(lintNotes(notes)).toContain(PRINTED);
      expect(notes.some((note) => note.includes('recommended.json'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

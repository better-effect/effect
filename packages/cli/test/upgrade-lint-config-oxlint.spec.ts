import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { Ports } from '../src/ports.ts';
import { hasFields, isListOf, isString, readJson } from './support/json-read.ts';
import {
  ESLINT_FILE,
  OXLINT_FILE,
  OXLINT_LINE,
  RECOMMENDED_PATH,
  STRICT_PATH,
  lintNotes,
  lintPorts,
  noteOf,
  occurrences,
  runUpgrade,
  seed,
  withoutEntry,
} from './support/lint-config.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  readFileText,
  realPorts,
} from './support/project.ts';
import { sourceTree } from './support/upgrade-format.ts';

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
const CRLF_COMMENT = '{\r\n  // keep this note\r\n  "extends": ["./base.json"]\r\n}\r\n';
const APPEND_ROWS: readonly (readonly [string, string, readonly string[]])[] = [
  ['a valid empty array', '{ "extends": [] }\n', []],
  [
    'a BOM, trailing comma and sibling property',
    '\uFEFF{\n  "extends": ["./base.json",],\n  "rules": {"no-console": "warn"}\n}\n',
    ['./base.json'],
  ],
];

describe('[upgrade-lint-config] the oxlint config', () => {
  it(
    '[OXP-02] a project with the package and no lint config gets a created .oxlintrc.json that extends strict',
    async () => {
      const dir = await seed();
      const { code, notes } = await runUpgrade(dir);
      const tree = await sourceTree(dir);
      expect(code).toBe(0);
      expect(lintNotes(notes)).toStrictEqual([CREATED]);
      const created = readJson(tree.get(OXLINT_FILE) ?? '{}', isExtends, OXLINT_FILE);
      expect(created.extends).toStrictEqual([STRICT_PATH]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-03] a second run writes nothing and the notes say unchanged',
    async () => {
      const dir = await seed();
      const created: string[] = [];
      const renamed: string[] = [];
      const ports: Ports = lintPorts({
        ...realPorts,
        fs: {
          ...realPorts.fs,
          createText: async (path, content) => {
            created.push(path);
            await realPorts.fs.createText?.(path, content);
          },
          rename: async (from, to) => {
            renamed.push(to);
            await realPorts.fs.rename(from, to);
          },
        },
      });
      const initial = await runUpgrade(dir, ports);
      const first = await sourceTree(dir);
      expect(lintNotes(initial.notes)).toStrictEqual([CREATED]);
      expect(created.filter((path) => path.startsWith(join(dir, OXLINT_FILE)))).toHaveLength(1);
      expect(renamed.filter((path) => path.startsWith(join(dir, OXLINT_FILE)))).toHaveLength(1);
      created.length = 0;
      renamed.length = 0;
      const { notes } = await runUpgrade(dir, ports);
      expect(await sourceTree(dir)).toStrictEqual(first);
      expect(lintNotes(notes)).toStrictEqual([UNCHANGED]);
      expect(created.filter((path) => path.startsWith(join(dir, OXLINT_FILE)))).toStrictEqual([]);
      expect(renamed.filter((path) => path.startsWith(join(dir, OXLINT_FILE)))).toStrictEqual([]);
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
      expect(occurrences(patched, `"${STRICT_PATH}"`)).toBe(1);
      expect(patched).toBe(`{
  // keep this note
  "extends": [
    "./base.json",
    "${STRICT_PATH}"
  ],
  "rules": {}
}
`);
      expect(lintNotes(notes)).toStrictEqual([PATCHED]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [label, text, previous] of APPEND_ROWS) {
    it(
      `[OXP-2066-14] ${label} gets exactly one strict entry at extends and preserves surrounding bytes`,
      async () => {
        const dir = await seed({ [OXLINT_FILE]: text });
        const { notes } = await runUpgrade(dir);
        const patched = await readFileText(dir, OXLINT_FILE);
        if (text.startsWith('\uFEFF')) {
          expect(patched.startsWith('\uFEFF')).toBe(true);
          expect(
            readJson(patched.slice(1).replace(',]', ']'), isExtends, OXLINT_FILE).extends,
          ).toStrictEqual([...previous, STRICT_PATH]);
          expect(withoutEntry(patched, STRICT_PATH)).toBe(text);
        } else {
          expect(readJson(patched, isExtends, OXLINT_FILE).extends).toStrictEqual([
            ...previous,
            STRICT_PATH,
          ]);
        }
        const withoutStrict =
          previous.length === 0
            ? patched.replace(`"${STRICT_PATH}"`, '')
            : withoutEntry(patched, STRICT_PATH);
        expect(withoutStrict).toBe(text);
        expect(lintNotes(notes)).toStrictEqual([PATCHED]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-05] a config with no extends gets one inserted property and keeps every original line',
    async () => {
      const dir = await seed({ [OXLINT_FILE]: NO_EXTENDS });
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, OXLINT_FILE);
      expect(patched.replace(`  "extends": ["${STRICT_PATH}"],\n`, '')).toBe(NO_EXTENDS);
      expect(readJson(patched, isExtends, OXLINT_FILE).extends).toStrictEqual([STRICT_PATH]);
      expect(lintNotes(notes)).toStrictEqual([PATCHED]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-06] a config that already extends strict is not written',
    async () => {
      const dir = await seed({ [OXLINT_FILE]: EXTENDS_STRICT });
      const created: string[] = [];
      const renamed: string[] = [];
      const ports: Ports = lintPorts({
        ...realPorts,
        fs: {
          ...realPorts.fs,
          createText: async (path, content) => {
            created.push(path);
            await realPorts.fs.createText?.(path, content);
          },
          rename: async (from, to) => {
            renamed.push(to);
            await realPorts.fs.rename(from, to);
          },
        },
      });
      const { notes } = await runUpgrade(dir, ports);
      expect(await readFileText(dir, OXLINT_FILE)).toBe(EXTENDS_STRICT);
      expect(lintNotes(notes)).toStrictEqual([UNCHANGED]);
      expect(created.filter((path) => path.startsWith(join(dir, OXLINT_FILE)))).toStrictEqual([]);
      expect(renamed.filter((path) => path.startsWith(join(dir, OXLINT_FILE)))).toStrictEqual([]);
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
      expect(lintNotes(notes)).toStrictEqual([PRINTED]);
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
        expect(lintNotes(notes)).toStrictEqual([PRINTED]);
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
      expect(lintNotes(notes)).toStrictEqual([PRINTED]);
      expect(
        notes.some((note) => note.includes(RECOMMENDED_PATH) && note.includes(STRICT_PATH)),
      ).toBe(true);

      const similar = '{ "extends": ["./presets/oxlint/strict.json"] }\n';
      const similarDir = await seed({ [OXLINT_FILE]: similar });
      const similarResult = await runUpgrade(similarDir);
      const similarPatched = await readFileText(similarDir, OXLINT_FILE);
      expect(readJson(similarPatched, isExtends, OXLINT_FILE).extends).toStrictEqual([
        './presets/oxlint/strict.json',
        STRICT_PATH,
      ]);
      expect(withoutEntry(similarPatched, STRICT_PATH)).toBe(similar);
      expect(lintNotes(similarResult.notes)).toStrictEqual([PATCHED]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-2066-3] with a formatter present the root lint config is not formatted and a CRLF config with a comment keeps its bytes',
    async () => {
      const dir = await seed(
        {
          [OXLINT_FILE]: CRLF_COMMENT,
          [ESLINT_FILE]: 'export default [];\n',
          'node_modules/.bin/oxfmt': '',
        },
        { tools: ['eslint', 'oxlint', 'typescript-eslint'] },
      );
      const formatted: string[] = [];
      const ports: Ports = lintPorts({
        ...realPorts,
        exec: {
          run: async (command, args, cwd, options) => {
            if (!command.endsWith('/.bin/oxfmt')) {
              return realPorts.exec.run(command, args, cwd, options);
            }
            formatted.push(...args);
            return Promise.resolve({ code: 0, stdout: '', stderr: '' });
          },
        },
      });
      const overrides = {
        codemod: async () =>
          Promise.resolve({
            passes: 1,
            changedFiles: ['src/index.ts'],
            residual: [],
            maxPassesReached: false,
            errors: [],
          }),
      };
      const firstRun = await runUpgrade(dir, ports, overrides);
      const patched = await readFileText(dir, OXLINT_FILE);
      const eslintPatched = await readFileText(dir, ESLINT_FILE);
      expect(lintNotes(firstRun.notes).toSorted()).toStrictEqual([
        noteOf('eslint', ESLINT_FILE, 'strict', 'patched'),
        PATCHED,
      ]);
      expect(eslintPatched).toContain('export default [');
      expect(eslintPatched).toContain('...betterEffect.configs.strict,');
      const source = join(dir, 'src/index.ts');
      expect(
        formatted.filter(
          (path) => path === source || path.endsWith(OXLINT_FILE) || path.endsWith(ESLINT_FILE),
        ),
      ).toStrictEqual([source]);

      const failedDir = await seed(
        { [OXLINT_FILE]: CRLF_COMMENT, [ESLINT_FILE]: 'export default [];\n' },
        { tools: ['eslint', 'oxlint', 'typescript-eslint'] },
      );
      await runUpgrade(failedDir, ports, {
        init: async () => {
          await Promise.resolve();
          return { detections: [], airlocks: [], changedFiles: [], lines: [] };
        },
        repair: async () => Promise.reject(new Error('repair stopped after lint config')),
      });
      expect(await readFileText(failedDir, 'be-migration/upgrade.json')).toMatch(
        /"filesRewritten"\s*:\s*true/u,
      );
      expect(withoutEntry(patched, STRICT_PATH)).toBe(CRLF_COMMENT);
      formatted.length = 0;
      const { notes } = await runUpgrade(dir, ports, overrides);
      expect(await readFileText(dir, OXLINT_FILE)).toBe(patched);
      expect(await readFileText(dir, ESLINT_FILE)).toBe(eslintPatched);
      expect(lintNotes(notes).toSorted()).toStrictEqual([
        noteOf('eslint', ESLINT_FILE, 'strict', 'unchanged'),
        UNCHANGED,
      ]);
      expect(
        formatted.filter(
          (path) => path === source || path.endsWith(OXLINT_FILE) || path.endsWith(ESLINT_FILE),
        ),
      ).toStrictEqual([source]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

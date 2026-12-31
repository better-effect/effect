import { panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import type { Ports } from '../src/ports.ts';
import { DEFAULT_STAGES } from '../src/upgrade.ts';
import {
  hasFields,
  isListOf,
  isOptional,
  isRecord,
  isString,
  readJson,
} from './support/json-read.ts';
import {
  ESLINT_IMPORT,
  INSTALL_LINE,
  MIGRATE_PATH,
  MIGRATE_SPREAD,
  OFF_RULE,
  OXLINT_FILE,
  OXLINT_LINE,
  STRICT_PATH,
  STRICT_SPREAD,
  isolatedDeclarations,
  leftOutLine,
  lintNotes,
  lintPorts,
  noteOf,
  runUpgrade,
  seed,
  sourceTree,
  withoutEntry,
  withoutSpread,
} from './support/lint-config.ts';
import type { LintDependency } from './support/lint-config.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  failingWritePorts,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const BOTH_TOOLS = ['eslint', 'oxlint'] as const;
const ESLINT_FILE = 'eslint.config.mjs';
const BOTH = 'strict+migrate-from-effect';
const isOxlintConfig = hasFields({ extends: isListOf(isString), rules: isOptional(isRecord) });

const OXLINT_STRICT = `{\n  "extends": ["${STRICT_PATH}"]\n}\n`;
const OXLINT_BOTH = `{\n  "extends": ["${STRICT_PATH}", "${MIGRATE_PATH}"]\n}\n`;
const ESLINT_STRICT = `${ESLINT_IMPORT}\n\nexport default [\n  ${STRICT_SPREAD}\n  { rules: {} },\n];\n`;
const ESLINT_BOTH = `${ESLINT_IMPORT}\n\nexport default [\n  ${STRICT_SPREAD}\n  ${MIGRATE_SPREAD}\n  { rules: {} },\n];\n`;

const NO_CONFIG_ROWS: readonly (readonly [string, string, string])[] = [
  ['oxlint', OXLINT_FILE, OXLINT_STRICT],
  ['eslint', ESLINT_FILE, ESLINT_STRICT],
];
const BOTH_CONFIG_ROWS: readonly (readonly [string, string, string])[] = [
  ['oxlint', OXLINT_FILE, OXLINT_BOTH],
  ['eslint', ESLINT_FILE, ESLINT_BOTH],
];
const WRITTEN_ROWS: readonly LintDependency[] = ['dependencies', 'devDependencies'];
const MISSING_PACKAGE_ROWS: readonly (readonly [string, string, readonly string[]])[] = [
  ['oxlint', OXLINT_FILE, [OXLINT_LINE]],
  ['eslint', ESLINT_FILE, [ESLINT_IMPORT, STRICT_SPREAD]],
];
const OFF_ROWS: readonly (readonly [string, string | undefined])[] = [
  ['the tsconfig leaves isolatedDeclarations off', undefined],
  ['there is no tsconfig', 'none'],
];

describe('[upgrade-lint-config] presets, compiler flags and the package check', () => {
  it(
    '[OXP-18] oxlint: effect code that remains adds migrate-from-effect next to strict',
    async () => {
      const dir = await seed({ [OXLINT_FILE]: OXLINT_STRICT }, { effectRemains: true });
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, OXLINT_FILE);
      expect(readJson(patched, isOxlintConfig, OXLINT_FILE).extends).toEqual([
        STRICT_PATH,
        MIGRATE_PATH,
      ]);
      expect(withoutEntry(patched, MIGRATE_PATH)).toBe(OXLINT_STRICT);
      expect(lintNotes(notes)).toContain(noteOf('oxlint', OXLINT_FILE, BOTH, 'patched'));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-19] ESLint: effect code that remains adds migrate-from-effect next to strict',
    async () => {
      const dir = await seed({ [ESLINT_FILE]: ESLINT_STRICT }, { effectRemains: true });
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, ESLINT_FILE);
      expect(patched).toContain(MIGRATE_SPREAD);
      expect(patched.split(STRICT_SPREAD)).toHaveLength(2);
      expect(withoutSpread(patched, MIGRATE_SPREAD)).toBe(ESLINT_STRICT);
      expect(lintNotes(notes)).toContain(noteOf('eslint', ESLINT_FILE, BOTH, 'patched'));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [tool, file, text] of NO_CONFIG_ROWS) {
    it(
      `[OXP-20] ${tool}: when no effect code remains, migrate-from-effect is not added`,
      async () => {
        const dir = await seed({ [file]: text });
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(text);
        expect(lintNotes(notes)).toContain(noteOf(tool, file, 'strict', 'unchanged'));
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [tool, file, text] of BOTH_CONFIG_ROWS) {
    it(
      `[OXP-21] ${tool}: a migrate-from-effect entry with no effect code left stays and the notes say it can go`,
      async () => {
        const dir = await seed({ [file]: text });
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(text);
        expect(
          lintNotes(notes).some(
            (note) => note.includes('migrate-from-effect') && note.includes('can be removed'),
          ),
        ).toBe(true);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-22] isolatedDeclarations on turns each left-out rule off in every written config and the notes carry its line',
    async () => {
      const dir = await seed({}, { tools: BOTH_TOOLS, tsconfig: isolatedDeclarations() });
      const { notes } = await runUpgrade(dir);
      const written = readJson(await readFileText(dir, OXLINT_FILE), isOxlintConfig, OXLINT_FILE);
      expect(written.rules?.[OFF_RULE]).toBe('off');
      expect(await readFileText(dir, ESLINT_FILE)).toContain(`'${OFF_RULE}': 'off'`);
      expect(notes.some((note) => note.includes(leftOutLine()))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [label, tsconfig] of OFF_ROWS) {
    it(
      `[OXP-23] ${label}, so no config gets an off entry`,
      async () => {
        const dir = await seed(
          {},
          { tools: BOTH_TOOLS, ...(tsconfig === undefined ? {} : { tsconfig }) },
        );
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, OXLINT_FILE)).not.toContain(OFF_RULE);
        expect(await readFileText(dir, ESLINT_FILE)).not.toContain(OFF_RULE);
        expect(lintNotes(notes)).toContain(noteOf('oxlint', OXLINT_FILE, 'strict', 'created'));
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-24] an unreadable tsconfig still gets strict with no off entry and the notes carry the evidence line',
    async () => {
      const dir = await seed({}, { tools: BOTH_TOOLS, tsconfig: '{ "compilerOptions": ' });
      const { notes } = await runUpgrade(dir);
      const written = readJson(await readFileText(dir, OXLINT_FILE), isOxlintConfig, OXLINT_FILE);
      expect(written.extends).toEqual([STRICT_PATH]);
      expect(written.rules?.[OFF_RULE]).toBeUndefined();
      expect(await readFileText(dir, ESLINT_FILE)).not.toContain(OFF_RULE);
      expect(notes.some((note) => note.includes('could not be read'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [tool, file, lines] of MISSING_PACKAGE_ROWS) {
    it(
      `[OXP-25] ${tool}: a manifest without @better-effect/lint gets no file and the notes hold the lines to add and the install command`,
      async () => {
        const dir = await seed({}, { lint: 'none', tools: [tool] });
        const { code, notes } = await runUpgrade(dir);
        const tree = await sourceTree(dir);
        expect(code).toBe(0);
        expect(tree.has(file)).toBe(false);
        expect(lintNotes(notes)).toContain(noteOf(tool, file, 'strict', 'print'));
        for (const line of lines) expect(notes.some((note) => note.includes(line))).toBe(true);
        expect(notes.some((note) => note.includes(INSTALL_LINE))).toBe(true);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const field of WRITTEN_ROWS) {
    it(
      `[OXP-26] the package in ${field} lets the stage write`,
      async () => {
        const dir = await seed({}, { lint: field });
        const { notes } = await runUpgrade(dir);
        const written = readJson(await readFileText(dir, OXLINT_FILE), isOxlintConfig, OXLINT_FILE);
        expect(written.extends).toEqual([STRICT_PATH]);
        expect(lintNotes(notes)).toContain(noteOf('oxlint', OXLINT_FILE, 'strict', 'created'));
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-27] lintConfig runs once, after deps and before repair, and learns whether effect code remains',
    async () => {
      const dir = await seed({}, { effectRemains: true });
      const calls: boolean[] = [];
      const { stages } = await runUpgrade(dir, lintPorts(), {
        lintConfig: async (input) => {
          calls.push(input.effectRemains);
          return Promise.resolve({ outcomes: [], changedFiles: [], notes: [] });
        },
      });
      expect(calls).toEqual([true]);
      expect(stages.filter((name) => ['deps', 'lintConfig', 'repair'].includes(name))).toEqual([
        'deps',
        'lintConfig',
        'repair',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-28] a lintConfig stage that throws ends the run with the stage failure exit code before repair',
    async () => {
      const dir = await seed();
      const { code, stages } = await runUpgrade(dir, lintPorts(), {
        lintConfig: async () => Promise.reject(new Error('boom in lintConfig')),
      });
      expect(code).toBe(ExitCode.INTERNAL);
      expect(stages).toContain('lintConfig');
      expect(stages).not.toContain('repair');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-29] a config that cannot be written is reported as print with the reason and the exit code stays',
    async () => {
      const dir = await seed();
      const ports = lintPorts(failingWritePorts((path) => path.includes(OXLINT_FILE)));
      const { code, notes } = await runUpgrade(dir, ports);
      const printed = noteOf('oxlint', OXLINT_FILE, 'strict', 'print');
      expect(code).toBe(0);
      expect((await sourceTree(dir)).has(OXLINT_FILE)).toBe(false);
      expect(
        lintNotes(notes).some((note) => note.startsWith(printed) && note.includes('disk full')),
      ).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('[upgrade-lint-config] a manifest that cannot be read safely', () => {
  const stage = async (dir: string, manifest: Readonly<Record<string, unknown>>, ports: Ports) =>
    DEFAULT_STAGES.lintConfig(
      {
        cwd: dir,
        project: { ...(await projectInfo(dir)), packageJson: manifest },
        effectRemains: false,
      },
      ports,
    );

  it('[OXP-30] a throwing getter makes the stage print with the reason and write nothing', async () => {
    const dir = await seed();
    const manifest = {
      get devDependencies(): never {
        return panic(new Error('manifest getter failed'));
      },
    };
    const result = await stage(dir, manifest, realPorts);
    expect(result.outcomes.map((outcome) => outcome.action)).toEqual(['print']);
    expect(result.notes.some((note) => note.includes('manifest getter failed'))).toBe(true);
    expect((await sourceTree(dir)).has(OXLINT_FILE)).toBe(false);
  });

  it('[OXP-2066-1] a proxy that throws on every read makes the stage print with the reason and write nothing', async () => {
    const dir = await seed();
    const manifest = new Proxy(
      {},
      {
        get: () => {
          return panic(new Error('manifest proxy failed'));
        },
      },
    );
    const result = await stage(dir, manifest, realPorts);
    expect(result.outcomes.map((outcome) => outcome.action)).toEqual(['print']);
    expect(result.notes.some((note) => note.includes('manifest proxy failed'))).toBe(true);
    expect((await sourceTree(dir)).has(OXLINT_FILE)).toBe(false);
  });

  it('[OXP-2066-2] a manifest changed after the stage began is read once, so the package check keeps its first answer', async () => {
    const dir = await seed();
    const manifest: Record<string, unknown> = {
      devDependencies: { '@better-effect/lint': '1.0.0' },
    };
    let mutated = false;
    const mutate = (): void => {
      if (mutated) return;
      mutated = true;
      Reflect.deleteProperty(manifest, 'devDependencies');
    };
    const ports: Ports = {
      ...realPorts,
      fs: {
        ...realPorts.fs,
        exists: async (path) => {
          mutate();
          return realPorts.fs.exists(path);
        },
        readText: async (path) => {
          mutate();
          return realPorts.fs.readText(path);
        },
        list: async (path) => {
          mutate();
          return realPorts.fs.list(path);
        },
      },
    };
    const result = await stage(dir, manifest, ports);
    expect(result.outcomes.map((outcome) => outcome.action)).toEqual(['created']);
    expect((await sourceTree(dir)).has(OXLINT_FILE)).toBe(true);
  });
});

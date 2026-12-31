import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
  ESLINT_FILE,
  ESLINT_IMPORT,
  INSTALL_LINE,
  LINT_PACKAGE,
  MIGRATE_PATH,
  MIGRATE_SPREAD,
  OFF_RULE,
  OXLINT_FILE,
  OXLINT_LINE,
  STRICT_PATH,
  STRICT_SPREAD,
  TS_ENTRY,
  TS_IMPORT,
  TS_PACKAGE,
  isolatedDeclarations,
  leftOutLine,
  lintNotes,
  lintPorts,
  noteOf,
  runUpgrade,
  seed,
  withoutEntry,
  withoutSpread,
} from './support/lint-config.ts';
import type { LintDependency } from './support/lint-config.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  failingWritePorts,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { sourceTree } from './support/upgrade-format.ts';

afterAll(cleanupProjects);

const BOTH_TOOLS = ['eslint', 'oxlint', TS_PACKAGE] as const;
const BOTH = 'strict+migrate-from-effect';
const isOxlintConfig = hasFields({ extends: isListOf(isString), rules: isOptional(isRecord) });

const OXLINT_STRICT = `{\n  "extends": ["${STRICT_PATH}"]\n}\n`;
const OXLINT_BOTH = `{\n  "extends": ["${STRICT_PATH}", "${MIGRATE_PATH}"]\n}\n`;
const ESLINT_STRICT = `${ESLINT_IMPORT}\n${TS_IMPORT}\n\nexport default [\n  ${STRICT_SPREAD}\n  ${TS_ENTRY}\n  { rules: {} },\n];\n`;
const ESLINT_BOTH = `${ESLINT_IMPORT}\n${TS_IMPORT}\n\nexport default [\n  ${STRICT_SPREAD}\n  ${MIGRATE_SPREAD}\n  ${TS_ENTRY}\n  { rules: {} },\n];\n`;
const PLAIN_ESLINT = 'export default [\n  { rules: {} },\n];\n';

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

const stageOn = async (dir: string, ports: Ports) =>
  DEFAULT_STAGES.lintConfig(
    { cwd: dir, project: await projectInfo(dir), effectRemains: false },
    ports,
  );

const actionsOf = (result: Awaited<ReturnType<typeof stageOn>>) =>
  result.outcomes
    .map((outcome) => [outcome.tool, outcome.action] as const)
    .toSorted(([left], [right]) => left.localeCompare(right));

const commandsOf = (notes: readonly string[]): readonly string[] =>
  notes.filter((note) => note.includes(' add -D ') || note.includes(' install -D '));

interface ManagerRow {
  readonly label: string;
  readonly lint: boolean;
  readonly extra?: Readonly<Record<string, string>>;
  readonly lockfile?: string;
  readonly declared?: string;
  readonly command: string;
}

const MANAGER_ROWS: readonly ManagerRow[] = [
  {
    label: 'only typescript-eslint is missing',
    lint: true,
    lockfile: 'pnpm-lock.yaml',
    command: 'pnpm add -D typescript-eslint',
  },
  {
    label: 'both are missing beside similar names',
    lint: false,
    extra: { 'typescript-eslint-extra': '1.0.0', '@typescript-eslint/parser': '1.0.0' },
    lockfile: 'pnpm-lock.yaml',
    command: 'pnpm add -D @better-effect/lint typescript-eslint',
  },
  {
    label: 'a yarn lockfile',
    lint: true,
    lockfile: 'yarn.lock',
    command: 'yarn add -D typescript-eslint',
  },
  {
    label: 'a bun lockfile',
    lint: true,
    lockfile: 'bun.lock',
    command: 'bun add -D typescript-eslint',
  },
  {
    label: 'an npm lockfile',
    lint: true,
    lockfile: 'package-lock.json',
    command: 'npm install -D typescript-eslint',
  },
  {
    label: 'a lockfile against a declared manager',
    lint: true,
    lockfile: 'pnpm-lock.yaml',
    declared: 'yarn@4.0.0',
    command: 'pnpm add -D typescript-eslint',
  },
  {
    label: 'a declared manager and no lockfile',
    lint: true,
    declared: 'yarn@4.0.0',
    command: 'yarn add -D typescript-eslint',
  },
  {
    label: 'no lockfile and no declaration',
    lint: true,
    command: 'npm install -D typescript-eslint',
  },
];

async function managerOutcome(row: ManagerRow): Promise<unknown> {
  const manifest = JSON.stringify({
    name: 'sample',
    packageManager: row.declared,
    devDependencies: {
      eslint: '1.0.0',
      ...row.extra,
      ...(row.lint ? { [LINT_PACKAGE]: '1.0.0' } : {}),
    },
  });
  const lockfile = row.lockfile === undefined ? {} : { [row.lockfile]: '{}\n' };
  const dir = await makeProject({ 'package.json': manifest, ...lockfile });
  const result = await stageOn(dir, realPorts);
  return {
    label: row.label,
    actions: actionsOf(result),
    written: (await sourceTree(dir)).has(ESLINT_FILE),
    commands: commandsOf(result.notes),
    imported: result.notes.some((note) => note.includes(TS_IMPORT)),
    registered: result.notes.some((note) => note.includes(TS_ENTRY)),
  };
}

interface BrokenRow {
  readonly label: string;
  readonly tool: string;
  readonly file: string;
  readonly text: string;
}

const BROKEN_ROWS: readonly BrokenRow[] = [
  { label: 'an empty oxlint config', tool: 'oxlint', file: OXLINT_FILE, text: '' },
  { label: 'an empty ESLint config', tool: 'eslint', file: ESLINT_FILE, text: '' },
  {
    label: 'a truncated ESLint config',
    tool: 'eslint',
    file: ESLINT_FILE,
    text: 'export default [\n',
  },
  {
    label: 'a repeated extends key',
    tool: 'oxlint',
    file: OXLINT_FILE,
    text: '{ "extends": [], "extends": [] }\n',
  },
];

async function brokenOutcome(row: BrokenRow): Promise<unknown> {
  const dir = await seed({ [row.file]: row.text }, { tools: [TS_PACKAGE] });
  const result = await stageOn(dir, realPorts);
  return {
    label: row.label,
    actions: actionsOf(result),
    changed: result.changedFiles,
    kept: (await readFileText(dir, row.file)) === row.text,
  };
}

describe('[upgrade-lint-config] presets, compiler flags and the package check', () => {
  it(
    '[OXP-18] oxlint: effect code that remains adds migrate-from-effect next to strict',
    async () => {
      const dir = await seed({ [OXLINT_FILE]: OXLINT_STRICT }, { effectRemains: true });
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, OXLINT_FILE);
      expect(readJson(patched, isOxlintConfig, OXLINT_FILE).extends).toStrictEqual([
        STRICT_PATH,
        MIGRATE_PATH,
      ]);
      expect(withoutEntry(patched, MIGRATE_PATH)).toBe(OXLINT_STRICT);
      expect(lintNotes(notes)).toStrictEqual([noteOf('oxlint', OXLINT_FILE, BOTH, 'patched')]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-19] ESLint: effect code that remains adds only migrate-from-effect to a complete setup',
    async () => {
      const dir = await seed(
        { [ESLINT_FILE]: ESLINT_STRICT },
        { effectRemains: true, tools: [TS_PACKAGE] },
      );
      const { notes } = await runUpgrade(dir);
      const patched = await readFileText(dir, ESLINT_FILE);
      expect(patched).toBe(ESLINT_BOTH);
      expect(withoutSpread(patched, MIGRATE_SPREAD)).toBe(ESLINT_STRICT);
      expect(lintNotes(notes)).toStrictEqual([noteOf('eslint', ESLINT_FILE, BOTH, 'patched')]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [tool, file, text] of NO_CONFIG_ROWS) {
    it(
      `[OXP-20] ${tool}: when no effect code remains, migrate-from-effect is not added`,
      async () => {
        const dir = await seed({ [file]: text }, { tools: [TS_PACKAGE] });
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(text);
        expect(lintNotes(notes)).toStrictEqual([noteOf(tool, file, 'strict', 'unchanged')]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const [tool, file, text] of BOTH_CONFIG_ROWS) {
    it(
      `[OXP-21] ${tool}: a migrate-from-effect entry with no effect code left stays and the notes say it can go`,
      async () => {
        const dir = await seed({ [file]: text }, { tools: [TS_PACKAGE] });
        const { notes } = await runUpgrade(dir);
        expect(await readFileText(dir, file)).toBe(text);
        expect(
          notes.some(
            (note) => note.includes('migrate-from-effect') && note.includes('can be removed'),
          ),
        ).toBe(true);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-22] isolatedDeclarations on turns each left-out rule off in every written config, and a second run keeps both',
    async () => {
      const dir = await seed({}, { tools: BOTH_TOOLS, tsconfig: isolatedDeclarations() });
      const { notes } = await runUpgrade(dir);
      const first = await sourceTree(dir);
      const written = readJson(first.get(OXLINT_FILE) ?? '{}', isOxlintConfig, OXLINT_FILE);
      expect(written.rules).toStrictEqual({ [OFF_RULE]: 'off' });
      expect(first.get(ESLINT_FILE)).toContain(`'${OFF_RULE}': 'off'`);
      expect(notes.some((note) => note.includes(leftOutLine()))).toBe(true);
      const retried = await runUpgrade(dir);
      expect(await sourceTree(dir)).toStrictEqual(first);
      expect(lintNotes(retried.notes).toSorted()).toStrictEqual([
        noteOf('eslint', ESLINT_FILE, 'strict', 'unchanged'),
        noteOf('oxlint', OXLINT_FILE, 'strict', 'unchanged'),
      ]);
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
        expect(lintNotes(notes).toSorted()).toStrictEqual([
          noteOf('eslint', ESLINT_FILE, 'strict', 'created'),
          noteOf('oxlint', OXLINT_FILE, 'strict', 'created'),
        ]);
        expect(await readFileText(dir, OXLINT_FILE)).not.toContain(OFF_RULE);
        expect(await readFileText(dir, ESLINT_FILE)).not.toContain(OFF_RULE);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it(
    '[OXP-24] an unreadable tsconfig still gets strict with no off entry and the notes carry the evidence line',
    async () => {
      const dir = await seed({}, { tools: BOTH_TOOLS, tsconfig: '{ "compilerOptions": ' });
      const { notes } = await runUpgrade(dir);
      const tree = await sourceTree(dir);
      const written = readJson(tree.get(OXLINT_FILE) ?? '{}', isOxlintConfig, OXLINT_FILE);
      expect(written.extends).toStrictEqual([STRICT_PATH]);
      expect(written.rules).toBeUndefined();
      expect(tree.get(ESLINT_FILE)).not.toContain(OFF_RULE);
      expect(notes.some((note) => note.includes('could not be read'))).toBe(true);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  for (const [tool, file, lines] of MISSING_PACKAGE_ROWS) {
    it(
      `[OXP-25] ${tool}: a manifest without @better-effect/lint gets no file and the notes hold the lines to add and the install command`,
      async () => {
        const dir = await seed({}, { lint: 'none', tools: [tool, TS_PACKAGE] });
        const { code, notes } = await runUpgrade(dir);
        const tree = await sourceTree(dir);
        expect(code).toBe(0);
        expect(tree.has(file)).toBe(false);
        expect(lintNotes(notes)).toStrictEqual([noteOf(tool, file, 'strict', 'print')]);
        for (const line of lines) expect(notes.some((note) => note.includes(line))).toBe(true);
        expect(commandsOf(notes)).toStrictEqual([INSTALL_LINE]);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  for (const field of WRITTEN_ROWS) {
    it(
      `[OXP-26] the lint package in ${field} and typescript-eslint in devDependencies let the stage write both`,
      async () => {
        const dir = await seed({}, { lint: field, tools: BOTH_TOOLS });
        const { notes } = await runUpgrade(dir);
        expect(lintNotes(notes).toSorted()).toStrictEqual([
          noteOf('eslint', ESLINT_FILE, 'strict', 'created'),
          noteOf('oxlint', OXLINT_FILE, 'strict', 'created'),
        ]);
        const written = readJson(await readFileText(dir, OXLINT_FILE), isOxlintConfig, OXLINT_FILE);
        expect(written.extends).toStrictEqual([STRICT_PATH]);
        expect(commandsOf(notes)).toStrictEqual([]);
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
      expect(calls).toStrictEqual([true]);
      expect(
        stages.filter((name) => ['deps', 'lintConfig', 'repair'].includes(name)),
      ).toStrictEqual(['deps', 'lintConfig', 'repair']);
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

  it(
    '[OXP-2066-5] an empty, truncated or repeated-key config and a failed read are kept and printed',
    async () => {
      expect(await Promise.all(BROKEN_ROWS.map(brokenOutcome))).toStrictEqual(
        BROKEN_ROWS.map((row) => ({
          label: row.label,
          actions: [[row.tool, 'print']],
          changed: [],
          kept: true,
        })),
      );
      const dir = await seed({ [OXLINT_FILE]: OXLINT_STRICT });
      const result = await stageOn(dir, {
        ...realPorts,
        fs: {
          ...realPorts.fs,
          readText: async (path) =>
            path.endsWith(OXLINT_FILE)
              ? Promise.reject(new Error('read refused'))
              : realPorts.fs.readText(path),
        },
      });
      expect(actionsOf(result)).toStrictEqual([['oxlint', 'print']]);
      expect(result.notes.some((note) => note.includes('read refused'))).toBe(true);
      expect(await readFileText(dir, OXLINT_FILE)).toBe(OXLINT_STRICT);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[OXP-2066-6] a config that changes between the plan and the write keeps the new text, and a retry patches it', async () => {
    const before = '{\n  "rules": {}\n}\n';
    const competing = '{\n  "rules": { "no-console": "warn" }\n}\n';
    const dir = await seed({ [OXLINT_FILE]: before });
    let edited = false;
    const result = await stageOn(dir, {
      ...realPorts,
      fs: {
        ...realPorts.fs,
        readText: async (path) => {
          const text = await realPorts.fs.readText(path);
          if (!edited && path.endsWith(OXLINT_FILE)) {
            edited = true;
            await writeFile(join(dir, OXLINT_FILE), competing);
          }
          return text;
        },
      },
    });
    expect(actionsOf(result)).toStrictEqual([['oxlint', 'print']]);
    expect(result.changedFiles).toStrictEqual([]);
    expect(await readFileText(dir, OXLINT_FILE)).toBe(competing);
    expect(actionsOf(await stageOn(dir, realPorts))).toStrictEqual([['oxlint', 'patched']]);
  });

  it('[OXP-2066-7] a failed write for one tool keeps the success of the other, and a retry writes only the rest', async () => {
    const dir = await seed({}, { tools: BOTH_TOOLS });
    const result = await stageOn(
      dir,
      failingWritePorts((path) => path.includes(ESLINT_FILE)),
    );
    expect(actionsOf(result)).toStrictEqual([
      ['eslint', 'print'],
      ['oxlint', 'created'],
    ]);
    expect(result.changedFiles).toStrictEqual([OXLINT_FILE]);
    expect(result.notes.some((note) => note.includes('disk full'))).toBe(true);
    expect((await sourceTree(dir)).has(ESLINT_FILE)).toBe(false);
    const retried = await stageOn(dir, realPorts);
    expect(actionsOf(retried)).toStrictEqual([
      ['eslint', 'created'],
      ['oxlint', 'unchanged'],
    ]);
    expect(retried.changedFiles).toStrictEqual([ESLINT_FILE]);
  });

  it(
    '[OXP-2066-10] missing packages give print, the setup and the command of the right manager with only the missing names',
    async () => {
      expect(await Promise.all(MANAGER_ROWS.map(managerOutcome))).toStrictEqual(
        MANAGER_ROWS.map((row) => ({
          label: row.label,
          actions: [['eslint', 'print']],
          written: false,
          commands: [row.command],
          imported: true,
          registered: true,
        })),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[OXP-2066-11] without typescript-eslint an existing ESLint config is kept while oxlint is written', async () => {
    const dir = await seed({ [ESLINT_FILE]: PLAIN_ESLINT }, { tools: ['oxlint'] });
    const result = await stageOn(dir, realPorts);
    expect(actionsOf(result)).toStrictEqual([
      ['eslint', 'print'],
      ['oxlint', 'created'],
    ]);
    expect(result.changedFiles).toStrictEqual([OXLINT_FILE]);
    expect(await readFileText(dir, ESLINT_FILE)).toBe(PLAIN_ESLINT);
    expect(commandsOf(result.notes)).toStrictEqual(['pnpm add -D typescript-eslint']);
  });
});

describe('[upgrade-lint-config] a manifest that cannot be read safely', () => {
  const stage = async (dir: string, manifest: Readonly<Record<string, unknown>>, ports: Ports) =>
    DEFAULT_STAGES.lintConfig(
      {
        cwd: dir,
        project: { ...(await projectInfo(dir)), packageJSON: manifest },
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
    expect(result.outcomes.map((outcome) => outcome.action)).toStrictEqual(['print']);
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
    expect(result.outcomes.map((outcome) => outcome.action)).toStrictEqual(['print']);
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
    expect(result.outcomes.map((outcome) => outcome.action)).toStrictEqual(['created']);
    expect((await sourceTree(dir)).has(OXLINT_FILE)).toBe(true);
  });
});

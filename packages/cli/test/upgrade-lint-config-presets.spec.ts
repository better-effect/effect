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
  ESLINT_STRICT_CREATED,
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
  occurrences,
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
  ['eslint', ESLINT_FILE, [ESLINT_IMPORT, TS_IMPORT, STRICT_SPREAD, TS_ENTRY]],
];
const OFF_ROWS: readonly (readonly [string, string | undefined])[] = [
  ['the tsconfig leaves isolatedDeclarations off', undefined],
  [
    'the tsconfig explicitly disables isolatedDeclarations',
    JSON.stringify({ compilerOptions: { isolatedDeclarations: false } }),
  ],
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
  readonly tools?: readonly string[];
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
    label: 'both tools miss the shared lint package and TypeScript support',
    lint: false,
    tools: ['eslint', 'oxlint'],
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
      ...Object.fromEntries((row.tools ?? ['eslint']).map((name) => [name, '1.0.0'])),
      ...row.extra,
      ...(row.lint ? { [LINT_PACKAGE]: '1.0.0' } : {}),
    },
  });
  const lockfile = row.lockfile === undefined ? {} : { [row.lockfile]: '{}\n' };
  const dir = await makeProject({ 'package.json': manifest, ...lockfile });
  const result = await stageOn(dir, realPorts);
  const tree = await sourceTree(dir);
  return {
    label: row.label,
    actions: actionsOf(result),
    written: tree.has(ESLINT_FILE),
    oxlintWritten: tree.has(OXLINT_FILE),
    commands: commandsOf(result.notes),
    eslintSetup:
      result.notes.some((note) => note.includes(ESLINT_IMPORT)) &&
      result.notes.some((note) => note.includes(TS_IMPORT)) &&
      result.notes.some((note) => note.includes(STRICT_SPREAD)) &&
      result.notes.some((note) => note.includes(TS_ENTRY)),
    oxlintSetup: result.notes.some((note) => note.includes(OXLINT_LINE)),
  };
}

interface BrokenRow {
  readonly label: string;
  readonly tool: string;
  readonly file: string;
  readonly text: string;
  readonly setup: readonly string[];
  readonly cause: string;
}

interface BrokenOutcome {
  readonly label: string;
  readonly actions: readonly (readonly [string, string])[];
  readonly changed: readonly string[];
  readonly kept: boolean;
  readonly guidance: string;
}

const BROKEN_ROWS: readonly BrokenRow[] = [
  {
    label: 'an empty oxlint config',
    tool: 'oxlint',
    file: OXLINT_FILE,
    text: '',
    setup: [OXLINT_LINE],
    cause: 'empty',
  },
  {
    label: 'an empty ESLint config',
    tool: 'eslint',
    file: ESLINT_FILE,
    text: '',
    setup: [ESLINT_IMPORT, TS_IMPORT, STRICT_SPREAD, TS_ENTRY],
    cause: 'empty',
  },
  {
    label: 'a truncated ESLint config',
    tool: 'eslint',
    file: ESLINT_FILE,
    text: 'export default [\n',
    setup: [ESLINT_IMPORT, TS_IMPORT, STRICT_SPREAD, TS_ENTRY],
    cause: 'truncated',
  },
  {
    label: 'a repeated extends key',
    tool: 'oxlint',
    file: OXLINT_FILE,
    text: '{ "extends": [], "extends": [] }\n',
    setup: [OXLINT_LINE],
    cause: 'duplicate',
  },
];

async function brokenOutcome(row: BrokenRow): Promise<BrokenOutcome> {
  const dir = await seed({ [row.file]: row.text }, { tools: [TS_PACKAGE] });
  const result = await stageOn(dir, realPorts);
  return {
    label: row.label,
    actions: actionsOf(result),
    changed: result.changedFiles,
    kept: (await readFileText(dir, row.file)) === row.text,
    guidance: result.notes.filter((note) => !note.startsWith('lint-config: ')).join('\n'),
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
      const eslint = first.get(ESLINT_FILE) ?? '';
      const written = readJson(first.get(OXLINT_FILE) ?? '{}', isOxlintConfig, OXLINT_FILE);
      expect(written.rules).toStrictEqual({ [OFF_RULE]: 'off' });
      expect(written.extends).toStrictEqual([STRICT_PATH]);
      expect(eslint).toContain(`'${OFF_RULE}': 'off'`);
      expect(occurrences(eslint, ESLINT_IMPORT)).toBe(1);
      expect(occurrences(eslint, TS_IMPORT)).toBe(1);
      expect(occurrences(eslint, STRICT_SPREAD)).toBe(1);
      expect(occurrences(eslint, TS_ENTRY)).toBe(1);
      expect(occurrences(eslint, `'${OFF_RULE}': 'off'`)).toBe(1);
      expect(eslint.indexOf(STRICT_SPREAD)).toBeLessThan(eslint.indexOf(`'${OFF_RULE}': 'off'`));
      expect(eslint.indexOf(TS_ENTRY)).toBeLessThan(eslint.indexOf(`'${OFF_RULE}': 'off'`));
      expect(eslint.indexOf(ESLINT_IMPORT)).toBeLessThan(eslint.indexOf(STRICT_SPREAD));
      expect(eslint.indexOf(TS_IMPORT)).toBeLessThan(eslint.indexOf(STRICT_SPREAD));
      expect(eslint.indexOf(`'${OFF_RULE}': 'off'`)).toBeGreaterThan(eslint.indexOf(TS_ENTRY));
      expect(occurrences(eslint, `'${OFF_RULE}': 'off'`)).toBe(1);
      expect(notes.filter((note) => note.includes(leftOutLine()))).toHaveLength(1);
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
        const tree = await sourceTree(dir);
        expect(lintNotes(notes).toSorted()).toStrictEqual([
          noteOf('eslint', ESLINT_FILE, 'strict', 'created'),
          noteOf('oxlint', OXLINT_FILE, 'strict', 'created'),
        ]);
        expect(tree.get(OXLINT_FILE)).toBe(OXLINT_STRICT);
        expect(tree.get(ESLINT_FILE)).toBe(ESLINT_STRICT_CREATED);
        expect(tree.get(OXLINT_FILE)).not.toContain(OFF_RULE);
        expect(tree.get(ESLINT_FILE)).not.toContain(OFF_RULE);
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
      expect(tree.get(ESLINT_FILE)).toBe(ESLINT_STRICT_CREATED);
      expect(tree.get(OXLINT_FILE)).toBe(OXLINT_STRICT);
      expect(tree.get(ESLINT_FILE)).not.toContain(OFF_RULE);
      const evidence = notes.filter((note) => note.includes('tsconfig'));
      expect(evidence).toHaveLength(1);
      expect(evidence[0]).toContain('could not be read');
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

  for (const lintField of WRITTEN_ROWS) {
    for (const tsField of WRITTEN_ROWS) {
      it(
        `[OXP-26] the lint package in ${lintField} and typescript-eslint in ${tsField} let the stage write both`,
        async () => {
          const packageJSON = {
            name: 'sample',
            dependencies: {
              ...(lintField === 'dependencies' ? { [LINT_PACKAGE]: '1.0.0' } : {}),
              ...(tsField === 'dependencies' ? { [TS_PACKAGE]: '1.0.0' } : {}),
            },
            devDependencies: {
              eslint: '1.0.0',
              oxlint: '1.0.0',
              ...(lintField === 'devDependencies' ? { [LINT_PACKAGE]: '1.0.0' } : {}),
              ...(tsField === 'devDependencies' ? { [TS_PACKAGE]: '1.0.0' } : {}),
            },
          };
          const dir = await makeProject({
            'package.json': JSON.stringify(packageJSON),
            'pnpm-lock.yaml': 'lockfileVersion: 9\n',
          });
          const result = await stageOn(dir, realPorts);
          expect(lintNotes(result.notes).toSorted()).toStrictEqual([
            noteOf('eslint', ESLINT_FILE, 'strict', 'created'),
            noteOf('oxlint', OXLINT_FILE, 'strict', 'created'),
          ]);
          const written = readJson(
            await readFileText(dir, OXLINT_FILE),
            isOxlintConfig,
            OXLINT_FILE,
          );
          expect(written.extends).toStrictEqual([STRICT_PATH]);
          expect(await readFileText(dir, ESLINT_FILE)).toBe(ESLINT_STRICT_CREATED);
          expect(commandsOf(result.notes)).toStrictEqual([]);

          const upgradedDir = await makeProject({
            'package.json': JSON.stringify(packageJSON),
            'pnpm-lock.yaml': 'lockfileVersion: 9\n',
          });
          const upgraded = await runUpgrade(upgradedDir);
          expect(lintNotes(upgraded.notes).toSorted()).toStrictEqual([
            noteOf('eslint', ESLINT_FILE, 'strict', 'created'),
            noteOf('oxlint', OXLINT_FILE, 'strict', 'created'),
          ]);
          expect(await readFileText(upgradedDir, ESLINT_FILE)).toBe(ESLINT_STRICT_CREATED);
          expect(
            readJson(await readFileText(upgradedDir, OXLINT_FILE), isOxlintConfig, OXLINT_FILE)
              .extends,
          ).toStrictEqual([STRICT_PATH]);
        },
        PIPELINE_TEST_TIMEOUT_MS,
      );
    }
  }
});

describe('[upgrade-lint-config] stage behavior and partial dependency installs', () => {
  it(
    '[OXP-27] lintConfig runs once, after deps and before repair, and learns whether effect code remains',
    async () => {
      const dir = await seed({}, { effectRemains: true });
      const calls: boolean[] = [];
      let originalPackage: Readonly<Record<string, unknown>> | undefined;
      let observedPackage: Readonly<Record<string, unknown>> | undefined;
      const { stages } = await runUpgrade(dir, lintPorts(), {
        applyDependencies: async (project, plan) => {
          originalPackage = project.packageJSON;
          await writeFile(
            join(dir, 'package.json'),
            JSON.stringify({
              name: 'sample',
              dependencies: { '@better-effect/lint': '1.0.0' },
              devDependencies: { eslint: '1.0.0', oxlint: '1.0.0', 'typescript-eslint': '1.0.0' },
            }),
          );
          return {
            changes: plan.changes,
            installCode: undefined,
            installOutput: '',
            exitCode: 0,
          };
        },
        lintConfig: async (input) => {
          calls.push(input.effectRemains);
          observedPackage = input.project.packageJSON;
          return Promise.resolve({ outcomes: [], changedFiles: [], notes: [] });
        },
      });
      expect(calls).toStrictEqual([true]);
      expect(originalPackage).toBeDefined();
      expect(originalPackage?.['dependencies']).not.toHaveProperty('@better-effect/lint');
      expect(observedPackage?.['dependencies']).toHaveProperty('@better-effect/lint', '1.0.0');
      expect(observedPackage).not.toBe(originalPackage);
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
      const broken = await Promise.all(BROKEN_ROWS.map(brokenOutcome));
      expect(
        broken.map(({ label, actions, changed, kept }) => ({ label, actions, changed, kept })),
      ).toStrictEqual(
        BROKEN_ROWS.map((row) => ({
          label: row.label,
          actions: [[row.tool, 'print']],
          changed: [],
          kept: true,
        })),
      );
      for (const [index, row] of BROKEN_ROWS.entries()) {
        for (const line of row.setup) expect(broken[index]?.guidance).toContain(line);
        expect(broken[index]?.guidance.toLowerCase()).toContain(row.cause);
        expect(broken[index]?.guidance).toContain(row.file);
      }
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
      expect(commandsOf(result.notes)).toStrictEqual([]);
      expect(actionsOf(await stageOn(dir, realPorts))).toStrictEqual([['oxlint', 'unchanged']]);

      const discoveryDir = await seed();
      const discoveryPorts: Ports = {
        ...realPorts,
        fs: {
          ...realPorts.fs,
          list: async (path) =>
            path === discoveryDir
              ? Promise.reject(new Error('directory refused'))
              : realPorts.fs.list(path),
        },
      };
      const discovery = await stageOn(discoveryDir, discoveryPorts);
      expect(discovery.outcomes.map((outcome) => outcome.action)).toStrictEqual(['print']);
      expect(discovery.notes.some((note) => note.includes('directory refused'))).toBe(true);
      expect((await sourceTree(discoveryDir)).has(OXLINT_FILE)).toBe(false);
      expect(actionsOf(await stageOn(discoveryDir, realPorts))).toStrictEqual([
        ['oxlint', 'created'],
      ]);

      const managerDir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          devDependencies: { eslint: '1.0.0', [LINT_PACKAGE]: '1.0.0' },
        }),
      });
      const managerPorts: Ports = {
        ...realPorts,
        fs: {
          ...realPorts.fs,
          exists: async (path) =>
            path.endsWith('pnpm-lock.yaml')
              ? Promise.reject(new Error('manager lookup refused'))
              : realPorts.fs.exists(path),
        },
      };
      const managerFailure = await stageOn(managerDir, managerPorts);
      expect(managerFailure.outcomes.map((outcome) => outcome.action)).toStrictEqual(['print']);
      expect(managerFailure.notes.some((note) => note.includes('manager lookup refused'))).toBe(
        true,
      );
      expect(commandsOf(managerFailure.notes)).toStrictEqual([]);
      expect((await sourceTree(managerDir)).has(ESLINT_FILE)).toBe(false);
      const managerRetry = await stageOn(managerDir, realPorts);
      expect(actionsOf(managerRetry)).toStrictEqual([['eslint', 'print']]);
      expect(commandsOf(managerRetry.notes)).toStrictEqual(['npm install -D typescript-eslint']);
      expect(managerRetry.notes.some((note) => note.includes(ESLINT_IMPORT))).toBe(true);
      expect(managerRetry.notes.some((note) => note.includes(TS_IMPORT))).toBe(true);
      expect(managerRetry.notes.some((note) => note.includes(STRICT_SPREAD))).toBe(true);
      expect(managerRetry.notes.some((note) => note.includes(TS_ENTRY))).toBe(true);

      const invalidDirectory = await seed();
      const invalidDirectoryResult = await stageOn(invalidDirectory, {
        ...realPorts,
        fs: {
          ...realPorts.fs,
          list: async (path) => {
            const entries = await realPorts.fs.list(path);
            const malformed = [...entries];
            Object.defineProperty(malformed, malformed.length, { value: 7 });
            return malformed;
          },
        },
      });
      expect(actionsOf(invalidDirectoryResult)).toStrictEqual([['oxlint', 'print']]);
      expect(invalidDirectoryResult.changedFiles).toStrictEqual([]);
      expect((await sourceTree(invalidDirectory)).has(OXLINT_FILE)).toBe(false);
      expect(actionsOf(await stageOn(invalidDirectory, realPorts))).toStrictEqual([
        ['oxlint', 'created'],
      ]);

      const invalidExists = await seed({ [OXLINT_FILE]: OXLINT_STRICT });
      const invalidExistsValue = new Proxy({ value: true }, { get: () => undefined }).value;
      const invalidExistsResult = await stageOn(invalidExists, {
        ...realPorts,
        fs: {
          ...realPorts.fs,
          entryExists: async (path) =>
            path.endsWith(OXLINT_FILE)
              ? invalidExistsValue
              : (realPorts.fs.entryExists?.(path) ?? realPorts.fs.exists(path)),
        },
      });
      expect(actionsOf(invalidExistsResult)).toStrictEqual([['oxlint', 'print']]);
      expect(invalidExistsResult.changedFiles).toStrictEqual([]);
      expect(invalidExistsResult.notes.join('\n')).toContain(OXLINT_FILE);
      expect(commandsOf(invalidExistsResult.notes)).toStrictEqual([]);
      expect(await readFileText(invalidExists, OXLINT_FILE)).toBe(OXLINT_STRICT);

      const invalidRead = await seed({ [OXLINT_FILE]: OXLINT_STRICT });
      const invalidReadValue = new Proxy({ value: OXLINT_STRICT }, { get: () => 17 }).value;
      const invalidReadResult = await stageOn(invalidRead, {
        ...realPorts,
        fs: {
          ...realPorts.fs,
          readText: async (path) =>
            path.endsWith(OXLINT_FILE) ? invalidReadValue : realPorts.fs.readText(path),
        },
      });
      expect(actionsOf(invalidReadResult)).toStrictEqual([['oxlint', 'print']]);
      expect(invalidReadResult.changedFiles).toStrictEqual([]);
      expect(invalidReadResult.notes.join('\n')).toContain(OXLINT_FILE);
      expect(commandsOf(invalidReadResult.notes)).toStrictEqual([]);
      expect(await readFileText(invalidRead, OXLINT_FILE)).toBe(OXLINT_STRICT);
      expect(actionsOf(await stageOn(invalidRead, realPorts))).toStrictEqual([
        ['oxlint', 'unchanged'],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[OXP-2066-6] a config changed after temp creation keeps intervening bytes and retry patches current input', async () => {
    const before = '{\n  "rules": {}\n}\n';
    const competing = '{\n  "rules": { "no-console": "warn" }\n}\n';
    for (const state of ['changed', 'appeared', 'removed', 'cleanup-fails'] as const) {
      const dir = await seed(state === 'appeared' ? {} : { [OXLINT_FILE]: before });
      let edited = false;
      let tempPath = '';
      const result = await stageOn(dir, {
        ...realPorts,
        fs: {
          ...realPorts.fs,
          createText: async (path, content) => {
            await realPorts.fs.createText?.(path, content);
            if (!edited && path.includes('.be-tmp-')) {
              edited = true;
              tempPath = path;
              if (state === 'removed') await realPorts.fs.remove(join(dir, OXLINT_FILE));
              else await writeFile(join(dir, OXLINT_FILE), competing);
            }
          },
          remove: async (path) =>
            state === 'cleanup-fails' && path.includes('.be-tmp-')
              ? Promise.reject(new Error('cleanup denied'))
              : realPorts.fs.remove(path),
        },
      });
      expect(edited).toBe(true);
      expect(actionsOf(result)).toStrictEqual([['oxlint', 'print']]);
      expect(result.notes.some((note) => note.includes(OXLINT_FILE))).toBe(true);
      expect(
        result.notes.some((note) =>
          /(?:changed|removed|appeared|intervening).*(?:during|while|before|target)|(?:during|while).*changed/iu.test(
            note,
          ),
        ),
      ).toBe(true);
      if (state === 'cleanup-fails') {
        expect(result.notes.some((note) => note.includes('cleanup denied'))).toBe(true);
      }
      expect(result.changedFiles).toStrictEqual([]);
      if (state === 'removed')
        expect(await realPorts.fs.exists(join(dir, OXLINT_FILE))).toBe(false);
      else expect(await readFileText(dir, OXLINT_FILE)).toBe(competing);
      expect(await realPorts.fs.exists(tempPath)).toBe(state === 'cleanup-fails');
      const retried = await stageOn(dir, realPorts);
      expect(actionsOf(retried)).toStrictEqual([
        ['oxlint', state === 'removed' ? 'created' : 'patched'],
      ]);
      const patched = await readFileText(dir, OXLINT_FILE);
      expect(patched).toContain(STRICT_PATH);
      if (state !== 'removed') expect(patched).toContain('"no-console": "warn"');
    }
  });

  it('[OXP-2066-7] a failed write for one tool keeps the success of the other, and a retry writes only the rest', async () => {
    const dir = await seed({}, { tools: BOTH_TOOLS });
    const renamed: string[] = [];
    const renameAttempts: string[] = [];
    const removed: string[] = [];
    let refuseOxlint = true;
    const ports: Ports = {
      ...realPorts,
      fs: {
        ...realPorts.fs,
        rename: async (from, to) => {
          renameAttempts.push(to);
          if (refuseOxlint && to.endsWith(OXLINT_FILE)) {
            refuseOxlint = false;
            return Promise.reject(new Error('second rename refused'));
          }
          renamed.push(to);
          await realPorts.fs.rename(from, to);
        },
        remove: async (path) => {
          removed.push(path);
          await realPorts.fs.remove(path);
        },
      },
    };
    const result = await stageOn(dir, ports);
    expect(actionsOf(result)).toStrictEqual([
      ['eslint', 'created'],
      ['oxlint', 'print'],
    ]);
    expect(result.changedFiles).toStrictEqual([ESLINT_FILE]);
    expect(
      result.notes.some(
        (note) => note.includes(OXLINT_FILE) && note.includes('second rename refused'),
      ),
    ).toBe(true);
    const firstTree = await sourceTree(dir);
    expect(firstTree.get(ESLINT_FILE)).toContain(STRICT_SPREAD);
    expect(firstTree.has(OXLINT_FILE)).toBe(false);
    expect(renamed).toHaveLength(1);
    expect(renamed[0]).toContain(ESLINT_FILE);
    expect(renameAttempts.map((path) => path.endsWith(OXLINT_FILE))).toStrictEqual([false, true]);
    expect(removed.some((path) => path.includes(OXLINT_FILE))).toBe(true);
    renamed.length = 0;
    renameAttempts.length = 0;
    removed.length = 0;
    const retried = await stageOn(dir, ports);
    expect(actionsOf(retried)).toStrictEqual([
      ['eslint', 'unchanged'],
      ['oxlint', 'created'],
    ]);
    expect(retried.changedFiles).toStrictEqual([OXLINT_FILE]);
    const secondTree = await sourceTree(dir);
    expect(secondTree.get(OXLINT_FILE)).toContain(STRICT_PATH);
    expect(secondTree.get(ESLINT_FILE)).toBe(firstTree.get(ESLINT_FILE));
    expect(renameAttempts.map((path) => path.endsWith(OXLINT_FILE))).toStrictEqual([true]);
    expect(renamed).toHaveLength(1);
    expect(renamed[0]?.endsWith(OXLINT_FILE)).toBe(true);
  });

  it(
    '[OXP-2066-10] missing packages give print, the setup and the command of the right manager with only the missing names',
    async () => {
      expect(await Promise.all(MANAGER_ROWS.map(managerOutcome))).toStrictEqual(
        MANAGER_ROWS.map((row) => ({
          label: row.label,
          actions: (row.tools ?? ['eslint'])
            .map((tool): readonly [string, string] => [tool, 'print'])
            .toSorted(([left], [right]) => left.localeCompare(right)),
          written: false,
          oxlintWritten: false,
          commands: [row.command],
          eslintSetup: (row.tools ?? ['eslint']).includes('eslint'),
          oxlintSetup: (row.tools ?? ['eslint']).includes('oxlint'),
        })),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OXP-2066-11] without typescript-eslint an existing ESLint config is kept while oxlint is written',
    async () => {
      const dir = await seed({ [ESLINT_FILE]: PLAIN_ESLINT }, { tools: ['oxlint'] });
      const result = await stageOn(dir, realPorts);
      expect(actionsOf(result)).toStrictEqual([
        ['eslint', 'print'],
        ['oxlint', 'created'],
      ]);
      expect(result.changedFiles).toStrictEqual([OXLINT_FILE]);
      expect(await readFileText(dir, ESLINT_FILE)).toBe(PLAIN_ESLINT);
      expect(
        readJson(await readFileText(dir, OXLINT_FILE), isOxlintConfig, OXLINT_FILE).extends,
      ).toStrictEqual([STRICT_PATH]);
      expect(commandsOf(result.notes)).toStrictEqual(['pnpm add -D typescript-eslint']);
      expect(result.notes.some((note) => note.includes(ESLINT_IMPORT))).toBe(true);
      expect(result.notes.some((note) => note.includes(TS_IMPORT))).toBe(true);
      expect(result.notes.some((note) => note.includes(STRICT_SPREAD))).toBe(true);
      expect(result.notes.some((note) => note.includes(TS_ENTRY))).toBe(true);

      const mixedUpgrade = await seed({ [ESLINT_FILE]: PLAIN_ESLINT }, { tools: ['oxlint'] });
      const upgradedMixed = await runUpgrade(mixedUpgrade);
      expect(await readFileText(mixedUpgrade, ESLINT_FILE)).toBe(PLAIN_ESLINT);
      expect(
        readJson(await readFileText(mixedUpgrade, OXLINT_FILE), isOxlintConfig, OXLINT_FILE)
          .extends,
      ).toStrictEqual([STRICT_PATH]);
      expect(lintNotes(upgradedMixed.notes).toSorted()).toStrictEqual([
        noteOf('eslint', ESLINT_FILE, 'strict', 'print'),
        noteOf('oxlint', OXLINT_FILE, 'strict', 'created'),
      ]);
      expect(commandsOf(upgradedMixed.notes)).toStrictEqual(['pnpm add -D typescript-eslint']);
      expect(upgradedMixed.notes.some((note) => note.includes(ESLINT_IMPORT))).toBe(true);
      expect(upgradedMixed.notes.some((note) => note.includes(TS_IMPORT))).toBe(true);
      expect(upgradedMixed.notes.some((note) => note.includes(STRICT_SPREAD))).toBe(true);
      expect(upgradedMixed.notes.some((note) => note.includes(TS_ENTRY))).toBe(true);

      const isolated = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          dependencies: { [LINT_PACKAGE]: '1.0.0', [TS_PACKAGE]: '1.0.0' },
          devDependencies: {},
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      });
      const isolatedResult = await stageOn(isolated, realPorts);
      expect(actionsOf(isolatedResult)).toStrictEqual([['oxlint', 'created']]);
      expect((await sourceTree(isolated)).has(OXLINT_FILE)).toBe(true);
      expect((await sourceTree(isolated)).has(ESLINT_FILE)).toBe(false);

      const sharedMissing = await seed({}, { lint: 'none', tools: BOTH_TOOLS });
      const throughUpgrade = await runUpgrade(sharedMissing);
      expect(throughUpgrade.stages).toContain('lintConfig');
      expect(lintNotes(throughUpgrade.notes).toSorted()).toStrictEqual([
        noteOf('eslint', ESLINT_FILE, 'strict', 'print'),
        noteOf('oxlint', OXLINT_FILE, 'strict', 'print'),
      ]);
      expect(commandsOf(throughUpgrade.notes)).toStrictEqual([INSTALL_LINE]);
      expect(throughUpgrade.notes.some((note) => note.includes(ESLINT_IMPORT))).toBe(true);
      expect(throughUpgrade.notes.some((note) => note.includes(TS_IMPORT))).toBe(true);
      expect(throughUpgrade.notes.some((note) => note.includes(STRICT_SPREAD))).toBe(true);
      expect(throughUpgrade.notes.some((note) => note.includes(TS_ENTRY))).toBe(true);
      expect(throughUpgrade.notes.some((note) => note.includes(OXLINT_LINE))).toBe(true);
      expect((await sourceTree(sharedMissing)).has(ESLINT_FILE)).toBe(false);
      expect((await sourceTree(sharedMissing)).has(OXLINT_FILE)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('[upgrade-lint-config] a manifest that cannot be read safely', () => {
  const stage = async (
    dir: string,
    manifest: Readonly<Record<string, unknown>>,
    ports: Ports,
    onPackageJSONRead: () => void = () => undefined,
  ) => {
    const project = { ...(await projectInfo(dir)) };
    Object.defineProperty(project, 'packageJSON', {
      get: () => {
        onPackageJSONRead();
        return manifest;
      },
    });
    return DEFAULT_STAGES.lintConfig({ cwd: dir, project, effectRemains: false }, ports);
  };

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

    const versionDir = await seed();
    const lintVersions = Object.defineProperty({}, LINT_PACKAGE, {
      enumerable: true,
      get: () => panic(new Error('dependency version should not be read')),
    });
    const versionResult = await stage(versionDir, { devDependencies: lintVersions }, realPorts);
    expect(versionResult.outcomes.map((outcome) => outcome.action)).toStrictEqual(['created']);
    expect(
      versionResult.notes.some((note) => note.includes('dependency version should not be read')),
    ).toBe(false);
    expect((await sourceTree(versionDir)).has(OXLINT_FILE)).toBe(true);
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

    const keysDir = await seed();
    const keysProxy = new Proxy(
      {},
      {
        ownKeys: () => panic(new Error('manifest enumeration failed')),
      },
    );
    const keysResult = await stage(keysDir, { devDependencies: keysProxy }, realPorts);
    expect(keysResult.outcomes.map((outcome) => outcome.action)).toStrictEqual(['print']);
    expect(keysResult.notes.some((note) => note.includes('manifest enumeration failed'))).toBe(
      true,
    );
    expect((await sourceTree(keysDir)).has(OXLINT_FILE)).toBe(false);
  });

  it('[OXP-2066-2] a manifest changed after the stage began is read once, so the package check keeps its first answer', async () => {
    const dependencyReads = {
      packageJSON: 0,
      dependencies: 0,
      devDependencies: 0,
      packageManager: 0,
    };
    const enumerationReads = { dependencies: 0, devDependencies: 0 };
    const dependencies = new Proxy<Record<string, string>>(
      {},
      {
        ownKeys: (target) => {
          enumerationReads.dependencies += 1;
          return Reflect.ownKeys(target);
        },
      },
    );
    const devDependencies = new Proxy<Record<string, string>>(
      { eslint: '1.0.0', '@better-effect/lint': '1.0.0' },
      {
        ownKeys: (target) => {
          enumerationReads.devDependencies += 1;
          return Reflect.ownKeys(target);
        },
      },
    );
    let manager = 'pnpm@9.0.0';
    const manifest: Record<string, unknown> = {
      name: 'sample',
      get packageManager() {
        dependencyReads.packageManager += 1;
        return manager;
      },
      get dependencies() {
        dependencyReads.dependencies += 1;
        return dependencies;
      },
      get devDependencies() {
        dependencyReads.devDependencies += 1;
        return devDependencies;
      },
    };
    const dir = await makeProject({
      'package.json': JSON.stringify({
        name: 'independent-disk-manifest',
        dependencies: { [LINT_PACKAGE]: '9.0.0' },
        devDependencies: { eslint: '9.0.0', [TS_PACKAGE]: '9.0.0' },
        packageManager: 'npm@9.0.0',
      }),
    });
    let mutated = false;
    const mutate = (): void => {
      if (mutated) return;
      mutated = true;
      dependencies['late-dependency'] = '1.0.0';
      devDependencies[TS_PACKAGE] = '1.0.0';
      manager = 'yarn@4.0.0';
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
    const result = await stage(dir, manifest, ports, () => {
      dependencyReads.packageJSON += 1;
    });
    expect(mutated).toBe(true);
    expect(dependencies['late-dependency']).toBe('1.0.0');
    expect(devDependencies[TS_PACKAGE]).toBe('1.0.0');
    expect(dependencyReads).toStrictEqual({
      packageJSON: 1,
      dependencies: 1,
      devDependencies: 1,
      packageManager: 1,
    });
    expect(enumerationReads).toStrictEqual({ dependencies: 1, devDependencies: 1 });
    expect(result.outcomes.map((outcome) => outcome.action)).toStrictEqual(['print']);
    expect(commandsOf(result.notes)).toStrictEqual(['pnpm add -D typescript-eslint']);
    expect(result.notes.some((note) => note.includes(TS_IMPORT))).toBe(true);
    expect((await sourceTree(dir)).has(ESLINT_FILE)).toBe(false);

    const positiveDir = await makeProject({
      'package.json': JSON.stringify({
        name: 'independent-positive-disk-manifest',
        dependencies: {},
        devDependencies: { eslint: '9.0.0' },
      }),
    });
    const positiveDependencies: Record<string, string> = {};
    const positiveDevDependencies: Record<string, string> = {
      oxlint: '1.0.0',
      [LINT_PACKAGE]: '1.0.0',
      [TS_PACKAGE]: '1.0.0',
    };
    let positiveChanged = false;
    const positiveManifest = {
      get dependencies() {
        return positiveDependencies;
      },
      get devDependencies() {
        return positiveDevDependencies;
      },
      get packageManager() {
        return 'pnpm@9.0.0';
      },
    };
    const mutatePositiveManifest = (): void => {
      if (positiveChanged) return;
      positiveChanged = true;
      Reflect.deleteProperty(positiveDevDependencies, LINT_PACKAGE);
    };
    const positivePorts: Ports = {
      ...realPorts,
      fs: {
        ...realPorts.fs,
        exists: async (path) => {
          mutatePositiveManifest();
          return realPorts.fs.exists(path);
        },
        readText: async (path) => {
          mutatePositiveManifest();
          return realPorts.fs.readText(path);
        },
        list: async (path) => {
          mutatePositiveManifest();
          return realPorts.fs.list(path);
        },
      },
    };
    const positive = await stage(positiveDir, positiveManifest, positivePorts);
    expect(positiveChanged).toBe(true);
    expect(actionsOf(positive)).toStrictEqual([['oxlint', 'created']]);
    expect((await sourceTree(positiveDir)).has(OXLINT_FILE)).toBe(true);

    for (const malformed of [null, 'not-a-dependency-map']) {
      const malformedDir = await seed();
      const malformedResult = await stage(malformedDir, { devDependencies: malformed }, realPorts);
      expect(malformedResult.outcomes.map((outcome) => outcome.action)).toStrictEqual(['print']);
      expect(malformedResult.changedFiles).toStrictEqual([]);
      expect((await sourceTree(malformedDir)).has(OXLINT_FILE)).toBe(false);
      expect(malformedResult.notes.join('\n')).toContain('devDependencies');
    }
  });
});

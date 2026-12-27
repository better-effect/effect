import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  RECIPE_PACKAGE_DIR,
  RSTEST_BIN,
  diskReader,
  main,
  rstestLister,
  testedReuse,
} from '../tested-reuse.ts';
import type {
  CaseLister,
  CollectedCase,
  Recipe,
  RegistryLoader,
  WorkspaceReader,
} from '../tested-reuse.ts';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(REPO_ROOT, 'tools/scripts/tested-reuse.ts');
const GENERATE = path.join(REPO_ROOT, 'packages/cli/src/generate.ts');
const RUNNER = path.join(REPO_ROOT, RSTEST_BIN);
const SPAWN_TIMEOUT_MS = 30_000;
const REPOSITORY_TIMEOUT_MS = 120_000;
const USAGE = 'usage: pnpm release:check (no arguments)';
const SETUP_FAILURE = /^tested-reuse: .+; nothing was checked$/;
const UNTESTED_RECIPES: readonly string[] = [
  'airlocks/lambda.ts',
  'airlocks/unknown.ts',
  'src/migrated/duration.ts',
  'src/migrated/flip.ts',
  'src/migrated/log.ts',
];

const FORMS_SPEC = [
  "import { describe, it } from '@rstest/core';",
  "describe('plain', () => {",
  "  it('control airlocks/a.ts', () => {});",
  "  it.each([1])('row airlocks/b.ts %s', () => {});",
  '});',
  "it.each([])('empty airlocks/c.ts %s', () => {});",
  'const local = { it: (title: string, run: () => void) => ({ title, run }) };',
  "local.it('local airlocks/d.ts', () => {});",
  'export const helper = (title: string) => {',
  '  it(title, () => {});',
  '};',
  "describe.skip('skipped', () => {",
  "  it('under skip airlocks/e.ts', () => {});",
  '});',
  "it.skip('skip airlocks/f.ts', () => {});",
  "it.todo('todo airlocks/g.ts');",
].join('\n');

const FOCUS_SPEC = [
  "import { it } from '@rstest/core';",
  "it.only('focused airlocks/h.ts', () => {});",
  "it('unfocused airlocks/i.ts', () => {});",
].join('\n');

const BROKEN_SPEC = [
  "import { it } from '@rstest/core';",
  "import { gone } from './gone.ts';",
  "it('never collected', () => gone());",
].join('\n');

const REGISTRY_SOURCE = [
  "const text = () => '';",
  'export const TEMPLATES = {',
  "  'airlocks/named.ts': { path: 'airlocks/named.ts', text },",
  "  'airlocks/forgotten.ts': { path: 'airlocks/forgotten.ts', text },",
  '};',
].join('\n');

const NAMING_SPEC = [
  "import { it } from '@rstest/core';",
  "it('writes airlocks/named.ts', () => {});",
].join('\n');

interface PrintedLine {
  readonly channel: 'out' | 'err';
  readonly text: string;
}

const tempDirs: string[] = [];
const printed: PrintedLine[] = [];

const printedOn = (channel: PrintedLine['channel']): readonly string[] =>
  printed.filter((line) => line.channel === channel).map((line) => line.text);

const manifest = (name: string, fields: Readonly<Record<string, unknown>> = {}): string =>
  JSON.stringify({ name, ...fields });

const recipe = (id: string): Recipe => ({ id, packageDir: RECIPE_PACKAGE_DIR });

const noCaseIn = (dir: string): string => `packages/${dir} has no runnable test case`;

const noTitleFor = (id: string): string =>
  `recipe ${id} (${RECIPE_PACKAGE_DIR}) has no runnable test whose name contains it`;

function memoryReader(manifests: Readonly<Record<string, string>>): WorkspaceReader {
  const files = new Map(
    Object.entries(manifests).map(([dir, text]) => [`packages/${dir}/package.json`, text]),
  );
  return {
    listPackageDirs: () => Object.keys(manifests),
    readText: (file) => files.get(file),
  };
}

function fakeLister(listings: Readonly<Record<string, readonly string[] | undefined>>): {
  readonly lister: CaseLister;
  readonly asked: readonly string[];
} {
  const asked: string[] = [];
  const lister: CaseLister = (packageDir) => {
    asked.push(packageDir);
    return listings[packageDir]?.map((name) => ({ file: `${packageDir}.spec.ts`, name }));
  };
  return { lister, asked };
}

function registryOf(...ids: readonly string[]): RegistryLoader {
  const templates = Object.fromEntries(ids.map((id) => [id, { path: id, text: () => '' }]));
  return async () => await Promise.resolve(templates);
}

function temporaryRoot(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'tested-reuse-'));
  tempDirs.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

function workspaceOf(...dirs: readonly string[]): string {
  return temporaryRoot(
    Object.fromEntries(
      dirs.map((dir) => [`packages/${dir}/package.json`, manifest(`@sample/${dir}`)]),
    ),
  );
}

async function runMain(
  root: string,
  recipesOf: RegistryLoader,
  lister: CaseLister,
): Promise<{
  readonly code: number;
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly channels: readonly string[];
}> {
  printed.splice(0);
  const code = await main([], root, recipesOf, lister);
  const channels = printed.map((line) => line.channel);
  return { code, out: printedOn('out'), err: printedOn('err'), channels };
}

const namesIn = (cases: readonly CollectedCase[] | undefined, file: string): readonly string[] =>
  (cases ?? [])
    .filter((found) => path.basename(found.file) === file)
    .map((found) => found.name)
    .toSorted();

async function templateIDs(): Promise<readonly string[]> {
  const loaded: unknown = await import(pathToFileURL(GENERATE).href);
  const templates = isRecord(loaded) ? loaded['TEMPLATES'] : undefined;
  return isRecord(templates) ? Object.keys(templates) : [];
}

beforeEach(() => {
  rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
    printed.push({ channel: 'out', text: parts.map(String).join(' ') });
  });
  rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    printed.push({ channel: 'err', text: parts.map(String).join(' ') });
  });
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('tested-reuse checks', () => {
  it('[TR-01] tested packages and recipes pass and each package is listed once', () => {
    const reader = memoryReader({ a: manifest('@sample/a'), cli: manifest('@sample/cli') });
    const { lister, asked } = fakeLister({
      a: ['a works'],
      cli: ['writes airlocks/x.ts and airlocks/y.ts'],
    });
    const report = testedReuse(reader, lister, [recipe('airlocks/x.ts'), recipe('airlocks/y.ts')]);
    expect(report).toEqual({ packages: 2, recipes: 2, problems: [], failed: [] });
    expect([...asked].toSorted()).toEqual(['a', 'cli']);
  });

  it('[TR-02] a published package without a runnable case is reported', () => {
    const reader = memoryReader({ a: manifest('@sample/a') });
    const report = testedReuse(reader, fakeLister({ a: [] }).lister, []);
    expect(report.problems).toEqual([noCaseIn('a')]);
    expect(report.failed).toEqual([]);
  });

  it('[TR-03] a recipe counts only when a cli case name contains its id', () => {
    const reader = memoryReader({ a: manifest('@sample/a'), cli: manifest('@sample/cli') });
    const problemsFor = (name: string): readonly string[] => {
      const { lister } = fakeLister({ a: ['covers airlocks/x.ts'], cli: [name] });
      return testedReuse(reader, lister, [recipe('airlocks/x.ts')]).problems;
    };
    expect(problemsFor('writes the files')).toEqual([noTitleFor('airlocks/x.ts')]);
    expect(problemsFor('recipes > airlocks/x.ts > generates')).toEqual([]);
    expect(problemsFor('generate > writes airlocks/x.ts')).toEqual([]);
  });

  it('[TR-04] a private package is neither checked nor counted', () => {
    const reader = memoryReader({
      a: manifest('@sample/a'),
      hidden: manifest('@sample/hidden', { private: true }),
    });
    const { lister, asked } = fakeLister({ a: ['a works'] });
    const report = testedReuse(reader, lister, []);
    expect(report).toEqual({ packages: 1, recipes: 0, problems: [], failed: [] });
    expect(asked).toEqual(['a']);
  });

  it('[TR-05] a manifest that is no object with a name is reported and the rest is checked', () => {
    const reader = memoryReader({ a: '[]', b: manifest('@sample/b') });
    const report = testedReuse(reader, fakeLister({ b: [] }).lister, []);
    expect([...report.problems].toSorted()).toEqual([
      'packages/a: package.json is not an object with a name',
      noCaseIn('b'),
    ]);
  });

  it('[TR-06] a package whose listing failed is listed as failed, not as untested', () => {
    const reader = memoryReader({ a: manifest('@sample/a'), b: manifest('@sample/b') });
    const report = testedReuse(reader, fakeLister({ a: ['a works'], b: undefined }).lister, []);
    expect(report.failed).toEqual(['packages/b']);
    expect(report.problems).toEqual([]);
  });
});

describe('tested-reuse command', () => {
  it('[TR-07] a tested workspace passes with a summary line', async () => {
    const root = workspaceOf('cli');
    const { lister } = fakeLister({ cli: ['writes airlocks/x.ts'] });
    const result = await runMain(root, registryOf('airlocks/x.ts'), lister);
    expect(result.code).toBe(0);
    expect(result.out).toEqual(['tested-reuse: 1 packages, 1 recipes, 0 without tests']);
    expect(result.err).toEqual([]);
  });

  it('[TR-08] [regression] untested items are printed in path order and fail the run', async () => {
    const root = workspaceOf('zulu', 'cli');
    const { lister } = fakeLister({ cli: ['writes the files'], zulu: [] });
    const result = await runMain(root, registryOf('airlocks/x.ts'), lister);
    expect(result.code).toBe(1);
    expect(result.err).toEqual([noTitleFor('airlocks/x.ts'), noCaseIn('zulu')]);
    expect(result.out).toEqual(['tested-reuse: 2 packages, 1 recipes, 2 without tests']);
    expect(result.channels).toEqual(['err', 'err', 'out']);
  });

  it('[TR-09] a setup failure exits 2 and says that nothing was checked', async () => {
    const passing = fakeLister({ cli: ['writes airlocks/x.ts'] }).lister;
    const failing = fakeLister({ cli: ['writes airlocks/x.ts'], b: undefined }).lister;
    const setups = [
      await runMain(temporaryRoot({}), registryOf('airlocks/x.ts'), passing),
      await runMain(
        workspaceOf('cli'),
        async () => await Promise.resolve('airlocks/x.ts'),
        passing,
      ),
      await runMain(workspaceOf('b', 'cli'), registryOf('airlocks/x.ts'), failing),
    ];
    expect(setups.map((result) => result.code)).toEqual([2, 2, 2]);
    const lines = setups.map((result) => [...result.out, ...result.err]);
    for (const line of lines) expect(line).toEqual([expect.stringMatching(SETUP_FAILURE)]);
    expect(lines[2]).toEqual([
      'tested-reuse: rstest list failed in packages/b; nothing was checked',
    ]);
  });

  it('[TR-10] an argument is refused with the usage line', { timeout: SPAWN_TIMEOUT_MS }, () => {
    const run = spawnSync(process.execPath, [SCRIPT, '--all'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
    });
    expect(run.stderr).toContain(USAGE);
    expect(run.status).toBe(2);
    expect(run.stdout).toBe('');
  });

  it(
    '[TR-14] the shipped command reads the cli registry and fails on a recipe no case names',
    { timeout: REPOSITORY_TIMEOUT_MS },
    () => {
      const root = temporaryRoot({
        'packages/cli/package.json': manifest('@sample/cli', { type: 'module' }),
        'packages/cli/src/generate.ts': REGISTRY_SOURCE,
        'packages/cli/test/cli.spec.ts': NAMING_SPEC,
      });
      symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
      const run = spawnSync(process.execPath, [SCRIPT], {
        cwd: root,
        encoding: 'utf8',
        timeout: REPOSITORY_TIMEOUT_MS,
      });
      expect(run.stdout).toBe('tested-reuse: 1 packages, 2 recipes, 1 without tests\n');
      expect(run.stderr.split('\n')).toContain(noTitleFor('airlocks/forgotten.ts'));
      expect(run.stderr).not.toContain(noTitleFor('airlocks/named.ts'));
      expect(run.status).toBe(1);
    },
  );
});

describe('tested-reuse runner', () => {
  it('[TR-11] only the cases the runner would run are collected', () => {
    const root = temporaryRoot({
      'packages/forms/test/forms.spec.ts': FORMS_SPEC,
      'packages/forms/test/focus.spec.ts': FOCUS_SPEC,
    });
    const cases = rstestLister(RUNNER, root)('forms');
    expect(namesIn(cases, 'forms.spec.ts')).toEqual([
      'plain > control airlocks/a.ts',
      'plain > row airlocks/b.ts 1',
    ]);
    expect(namesIn(cases, 'focus.spec.ts')).toEqual(['focused airlocks/h.ts']);
    expect(cases).toHaveLength(3);
  });

  it('[TR-12] a runner that cannot collect gives no listing', () => {
    const root = temporaryRoot({ 'packages/broken/test/broken.spec.ts': BROKEN_SPEC });
    expect(rstestLister(RUNNER, root)('broken')).toBeUndefined();
  });

  it(
    '[TR-13] [regression] the repository state of the cli and sync packages is reported as it is',
    { timeout: REPOSITORY_TIMEOUT_MS },
    async () => {
      const disk = diskReader(REPO_ROOT);
      const reader: WorkspaceReader = {
        listPackageDirs: () => ['cli', 'sync'],
        readText: (file) => disk.readText(file),
      };
      const recipes = (await templateIDs()).map(recipe);
      const report = testedReuse(reader, rstestLister(RUNNER, REPO_ROOT), recipes);
      expect(report.failed).toEqual([]);
      expect(report.packages).toBe(2);
      expect(report.recipes).toBe(16);
      expect([...report.problems].toSorted()).toEqual(
        // `sync` has its spec, so only recipes of the CLI are left.
        UNTESTED_RECIPES.map(noTitleFor).toSorted(),
      );
    },
  );
});

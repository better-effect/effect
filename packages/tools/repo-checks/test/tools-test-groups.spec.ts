import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { globSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const TOOLS_ROOT = path.resolve(import.meta.dirname, '../../../../tools');
const SPEC_FOLDERS: readonly string[] = ['scripts/test', 'lint-fixtures/test'];
const GROUP_PREFIX = 'test-';
const RUN_PREFIX = 'rstest run ';
const FILTER_PATTERN = /^(?:scripts|lint-fixtures)\/test\/[\w./-]*$/u;
const SUPPORT = path.resolve(TOOLS_ROOT, '../ze-factory/support');
const PICK = path.join(SUPPORT, 'pick');
const PROCESS_DOCS = path.join(SUPPORT, 'process-docs');
const PICK_SUITES: readonly string[] = [
  'author-trust',
  'choose-started',
  'decide-rule',
  'limits-file',
  'model-family',
  'pick',
  'pick-access',
  'pick-approved',
  'pick-board',
  'pick-board-speed',
  'pick-cache',
  'pick-categories',
  'pick-checks',
  'pick-decisions',
  'pick-details-fresh',
  'pick-gh',
  'pick-left-blockers',
  'pick-own-vendor',
  'pick-ownership',
  'pick-top-decide',
  'pick-vendors',
  'pick-verdicts',
  'pick-warm',
  'pickable-in',
  'workflows',
];
const PROCESS_DOCS_SUITES: readonly string[] = ['m2', 'process-doc', 'process-trace'];

type JSONValue = Readonly<Record<string, unknown>>;
type Groups = ReadonlyMap<string, readonly string[]>;

function readText(relative: string): string {
  return readFileSync(path.join(TOOLS_ROOT, relative), 'utf8');
}

function readProject(): JSONValue {
  const parsed: unknown = JSON.parse(readText('project.json'));
  if (!isRecord(parsed)) assert.fail('tools/project.json is not a JSON object');
  return parsed;
}

function targetsOf(project: JSONValue): JSONValue {
  const targets = project['targets'];
  return isRecord(targets) ? targets : {};
}

function optionOf(target: unknown, key: string): string {
  const options = isRecord(target) ? target['options'] : undefined;
  const value = isRecord(options) ? options[key] : undefined;
  return typeof value === 'string' ? value : '';
}

function filtersOf(command: string): readonly string[] {
  return command.startsWith(RUN_PREFIX)
    ? command
        .slice(RUN_PREFIX.length)
        .split(' ')
        .filter((filter) => filter !== '')
    : [];
}

function groupsOf(project: JSONValue): Groups {
  const targets = targetsOf(project);
  return new Map(
    Object.keys(targets)
      .filter((name) => name.startsWith(GROUP_PREFIX))
      .map((name): [string, readonly string[]] => [
        name,
        filtersOf(optionOf(targets[name], 'command')),
      ]),
  );
}

function specsUnder(folder: string): readonly string[] {
  return readdirSync(path.join(TOOLS_ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : specsUnder(relative);
    return entry.name.endsWith('.spec.ts') ? [relative] : [];
  });
}

function ownersOf(file: string, groups: Groups): readonly string[] {
  const lower = file.toLowerCase();
  return [...groups]
    .filter(([, filters]) => filters.some((filter) => lower.includes(filter.toLowerCase())))
    .map(([name]) => name);
}

function problemsOf(files: readonly string[], groups: Groups): readonly string[] {
  return files.flatMap((file) => {
    const owners = ownersOf(file, groups);
    if (owners.length === 1) return [];
    return [owners.length === 0 ? `${file}: no group` : `${file}: ${owners.join(', ')}`];
  });
}

const project = readProject();
const groups = groupsOf(project);
const targets = targetsOf(project);
const files = SPEC_FOLDERS.flatMap(specsUnder);

describe('[tools-test-groups] every tools spec file runs in exactly one cached group', () => {
  it('[TG-01] every spec file under tools belongs to exactly one test group', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(problemsOf(files, groups)).toStrictEqual([]);
  });

  it('[TG-02] every test group matches at least one spec file', () => {
    expect(groups.size).toBeGreaterThan(1);
    const empty = [...groups.keys()].filter(
      (name) => !files.some((file) => ownersOf(file, groups).includes(name)),
    );
    expect(empty).toStrictEqual([]);
  });

  it('[TG-03] every test group runs rstest in the tools folder with path filters only', () => {
    const bad = [...groups].flatMap(([name, filters]) => {
      const target = targets[name];
      const command = optionOf(target, 'command');
      const wrong = filters.filter((filter) => !FILTER_PATTERN.test(filter));
      const problems = [
        ...(filters.length === 0 ? ['no filter'] : []),
        ...(command.startsWith(RUN_PREFIX) ? [] : ['not an rstest run command']),
        ...(optionOf(target, 'cwd') === 'tools' ? [] : ['cwd is not tools']),
        ...wrong.map((filter) => `bad filter ${filter}`),
      ];
      return problems.map((problem) => `${name}: ${problem}`);
    });
    expect(bad).toStrictEqual([]);
  });

  it('[TG-04] no test group repeats a filter of another group', () => {
    const seen = new Map<string, string>();
    const repeated: string[] = [];
    for (const [name, filters] of groups) {
      for (const filter of filters) {
        const first = seen.get(filter);
        if (first !== undefined && first !== name) repeated.push(`${filter}: ${first}, ${name}`);
        seen.set(filter, name);
      }
    }
    expect(repeated).toStrictEqual([]);
  });

  it('[TG-05] the rstest config includes the same spec folders the groups cover', () => {
    const config = readText('rstest.config.ts');
    const uncovered = SPEC_FOLDERS.filter((folder) => !config.includes(`'${folder}/**/*.spec.ts'`));
    expect(uncovered).toStrictEqual([]);
  });

  it('[TG-06] [regression] a spec file that no group filter matches is reported', () => {
    const fixture: Groups = new Map([['test-a', ['scripts/test/alpha']]]);
    const listed = ['scripts/test/alpha-one.spec.ts', 'scripts/test/new.spec.ts'];
    expect(problemsOf(listed, fixture)).toStrictEqual(['scripts/test/new.spec.ts: no group']);
  });

  it('[TG-07] [regression] a spec file that two groups match is reported with both names', () => {
    const fixture: Groups = new Map([
      ['test-a', ['scripts/test/lint']],
      ['test-b', ['scripts/test/lint-api']],
    ]);
    expect(problemsOf(['scripts/test/lint-api.spec.ts'], fixture)).toStrictEqual([
      'scripts/test/lint-api.spec.ts: test-a, test-b',
    ]);
    expect(problemsOf(['scripts/test/lint-x.spec.ts'], fixture)).toStrictEqual([]);
  });

  it('[TG-08] there are no groups, no files or a different letter case', () => {
    expect(problemsOf(['scripts/test/a.spec.ts'], new Map())).toStrictEqual([
      'scripts/test/a.spec.ts: no group',
    ]);
    expect(problemsOf([], new Map([['test-a', ['scripts/test/a']]]))).toStrictEqual([]);
    const upper: Groups = new Map([['test-a', ['scripts/test/A']]]);
    expect(problemsOf(['scripts/test/a.spec.ts'], upper)).toStrictEqual([]);
  });

  it('[TG-09] a command that is not an rstest run has no filters and a bad filter is rejected', () => {
    expect(filtersOf('node run.js scripts/test/a')).toStrictEqual([]);
    expect(filtersOf('rstest run')).toStrictEqual([]);
    expect(filtersOf('rstest run  scripts/test/a   scripts/test/b')).toStrictEqual([
      'scripts/test/a',
      'scripts/test/b',
    ]);
    expect(FILTER_PATTERN.test('../scripts/test/a')).toBe(false);
    expect(FILTER_PATTERN.test('/abs/scripts/test/a')).toBe(false);
    expect(FILTER_PATTERN.test('scripts/test/a b')).toBe(false);
    expect(FILTER_PATTERN.test('lint-fixtures/test/')).toBe(true);
  });

  it('[TG-10] a project file without targets has no groups', () => {
    expect(groupsOf({}).size).toBe(0);
    expect(groupsOf({ targets: 'none' }).size).toBe(0);
    const odd = { targets: { test: {}, 'test-a': { options: { command: 1 } } } };
    expect(groupsOf(odd)).toStrictEqual(new Map([['test-a', []]]));
  });

  it('[TG-14] [regression] the two api-spec-types specs under tools belong to the group test-docs and to no other (valid)', () => {
    const owned = files
      .filter((file) => file.includes('api-spec-types'))
      .toSorted()
      .map((file) => [file, ownersOf(file, groups)] as const);
    expect(owned).toStrictEqual([
      ['scripts/test/api-spec-types-entry.spec.ts', ['test-docs']],
      ['scripts/test/api-spec-types.spec.ts', ['test-docs']],
    ]);
  });
});

interface SuiteConfig {
  readonly include?: readonly string[];
  readonly exclude?: unknown;
}

async function readSuiteConfig(folder: string): Promise<SuiteConfig> {
  const url = pathToFileURL(path.join(folder, 'rstest.config.ts')).href;
  const loaded: unknown = await import(url);
  const config = isRecord(loaded) ? loaded['default'] : undefined;
  if (!isRecord(config)) assert.fail(`${folder}/rstest.config.ts has no default config`);
  const include = config['include'];
  return {
    include: Array.isArray(include) ? include.filter((item) => typeof item === 'string') : [],
    exclude: config['exclude'],
  };
}

function readJSON(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

describe('[tools-test-groups] the AI SDLC tool suites and commands outside tools', () => {
  it('[TG-11] the rstest configs of pick and process-docs discover their own suites and exclude nothing', async () => {
    const suitesOf = async (folder: string): Promise<readonly string[]> => {
      const config = await readSuiteConfig(folder);
      expect(config.exclude).toBeUndefined();
      const found = (config.include ?? []).flatMap((pattern) => globSync(pattern, { cwd: folder }));
      return [...new Set(found.map((file) => path.basename(file, '.spec.ts')))].toSorted();
    };
    expect(await suitesOf(PICK)).toStrictEqual(PICK_SUITES);
    expect(await suitesOf(PROCESS_DOCS)).toStrictEqual(PROCESS_DOCS_SUITES);
  });

  it('[TG-12] the Nx names of pick and process-docs and the wrappers tools:process-docs and tools:process-trace stay', () => {
    expect(readJSON(path.join(PICK, 'project.json'))).toMatchObject({
      name: 'tools-pick',
    });
    expect(readJSON(path.join(PROCESS_DOCS, 'project.json'))).toMatchObject({
      name: 'tools-process-docs',
    });
    expect(optionOf(targets['process-docs'], 'command')).toBe('nx run tools-process-docs:run');
    expect(optionOf(targets['process-trace'], 'command')).toBe(
      'nx run tools-process-docs:trace --logs={args.logs}',
    );
  });

  it('[TG-13] no tracked file stays at the old folders of the moved packages, so a stale copy cannot register a package again', () => {
    const listed = spawnSync(
      'git',
      [
        'ls-files',
        'packages/ai-sdlc',
        'packages/tools/otel-report',
        'packages/tools/worker-report',
      ],
      { cwd: path.resolve(TOOLS_ROOT, '..'), encoding: 'utf8' },
    );
    expect(listed.status).toBe(0);
    expect(listed.stdout.trim()).toBe('');
  });
});

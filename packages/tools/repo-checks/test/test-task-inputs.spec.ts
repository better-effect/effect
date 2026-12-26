import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { branchBase } from './support/branch-base.ts';
import { plansOf, planWatches, taskPlans } from './support/nx-task-plans.ts';
import { readsBehind, readsOf } from './support/spec-reads.ts';
import type { TaskPlans } from './support/nx-task-plans.ts';
import type { SourceFiles } from './support/spec-reads.ts';
import { newReads, packageTestTasks, readProblem, unwatchedReads } from './support/task-reads.ts';
import type { TestTask } from './support/task-reads.ts';

const NX_TIMEOUT_MS = 240_000;
const TOOLS = 'tools';
const SCRIPTS = 'tools/scripts/';
const GROUP_PREFIX = 'test-';
const RUN_PREFIX = 'rstest run ';

const filesFrom = (texts: Readonly<Record<string, string>>): SourceFiles => ({
  has: (file) => Object.hasOwn(texts, file),
  textOf: (file) => texts[file] ?? '',
});

const DEMO = filesFrom({
  'packages/demo/test/a.spec.ts':
    "import { b } from './support/b.ts';\nimport { gone } from './gone.ts';\nimport 'node:fs';\n",
  'packages/demo/test/support/b.ts':
    "export { c } from '../../../other/test/c.ts';\nimport type { A } from '../a.spec.ts';\n",
  'packages/other/test/c.ts': "const page = join(ROOT, 'docs/page.md');\n",
  'docs/page.md': "import { d } from './d.ts';\n",
  'docs/d.ts': '',
});
const DEMO_TASK: TestTask = {
  task: 'demo:test',
  root: 'packages/demo',
  specs: ['packages/demo/test/a.spec.ts'],
};

function trackedFiles(): readonly string[] {
  const listed = spawnSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd: REPOSITORY_ROOT,
      encoding: 'utf8',
      maxBuffer: 100_000_000,
    },
  );
  expect(listed.status).toBe(0);
  return listed.stdout.split('\0').filter((file) => file !== '');
}

const read = (file: string): string => readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');

function valueAt(value: unknown, ...keys: readonly string[]): unknown {
  let held = value;
  for (const key of keys) held = isRecord(held) ? held[key] : undefined;
  return held;
}

function toolGroups(tracked: readonly string[]): readonly TestTask[] {
  const targets = valueAt(JSON.parse(read(`${TOOLS}/project.json`)), 'targets');
  const specs = tracked.filter((file) => file.startsWith(`${TOOLS}/`) && file.endsWith('.spec.ts'));
  return Object.entries(isRecord(targets) ? targets : {})
    .filter(([name]) => name.startsWith(GROUP_PREFIX))
    .map(([name, target]) => {
      const command = valueAt(target, 'options', 'command');
      const filters = isString(command) ? command.slice(RUN_PREFIX.length).split(' ') : [];
      return {
        task: `${TOOLS}:${name}`,
        root: TOOLS,
        specs: specs.filter((file) => filters.some((filter) => file.includes(`/${filter}`))),
      };
    });
}

function cachedTestProjects(tracked: readonly string[]): ReadonlyMap<string, string> {
  const manifests = tracked.filter((file) => file.endsWith('/project.json'));
  return new Map(
    manifests.flatMap((file): readonly (readonly [string, string])[] => {
      const project: unknown = JSON.parse(read(file));
      const name = valueAt(project, 'name');
      const test = valueAt(project, 'targets', 'test');
      const cached = isRecord(test) && test['cache'] !== false;
      return isString(name) && name !== TOOLS && cached ? [[name, path.dirname(file)]] : [];
    }),
  );
}

describe('the inputs of the test targets hold the files that their specs read', () => {
  it('[TTI-01] a read is a relative import or a path below the repository root, to a file that exists', () => {
    expect(readsOf('packages/demo/test/a.spec.ts', DEMO)).toStrictEqual([
      'packages/demo/test/support/b.ts',
    ]);
    expect(readsOf('packages/other/test/c.ts', DEMO)).toStrictEqual(['docs/page.md']);
    const url = "new URL('../x.json', import.meta.url); path.join(scratch, 'x.json');\n";
    const files = filesFrom({ 'a/b/c.ts': url, 'a/x.json': '', 'x.json': '' });
    expect(readsOf('a/b/c.ts', files)).toStrictEqual(['a/x.json']);
  });

  it('[TTI-02] the reads go through each module once, and stop at a file that is no module', () => {
    expect(readsBehind(DEMO_TASK.specs, DEMO)).toStrictEqual([
      { by: 'packages/demo/test/a.spec.ts', file: 'packages/demo/test/support/b.ts' },
      { by: 'packages/demo/test/support/b.ts', file: 'packages/other/test/c.ts' },
      { by: 'packages/other/test/c.ts', file: 'docs/page.md' },
    ]);
    expect(readsBehind([], DEMO)).toStrictEqual([]);
  });

  it('[TTI-03] a negated input wins over each input of its set, also over a later one', () => {
    const plan = ['tools:tools/**/*,!tools/scripts/**/*,tools/scripts/a.ts', 'env:CI', 'npm:a/b'];
    expect(planWatches(plan, 'tools/config/a.json')).toBe(true);
    expect(planWatches(plan, 'tools/scripts/a.ts')).toBe(false);
    expect(planWatches([...plan, 'workspace:[{workspaceRoot}/docs/*]'], 'docs/a.md')).toBe(true);
    expect(planWatches([...plan, 'workspace:[{workspaceRoot}/docs/*]'], 'docs/b/a.md')).toBe(false);
    expect(planWatches([], 'docs/a.md')).toBe(false);
  });

  it('[TTI-04] a read outside the inputs is a problem that names the input, and an unknown task holds nothing', () => {
    const plans = new Map([
      ['demo:test', ['demo:packages/demo/**/*', 'other:packages/other/**/*']],
    ]);
    const reads = unwatchedReads(DEMO_TASK, plans, DEMO);
    expect(reads.map((found) => readProblem(DEMO_TASK.task, found))).toStrictEqual([
      'demo:test: packages/other/test/c.ts reads docs/page.md, and no input of the task holds it. Add "{workspaceRoot}/docs/page.md" or its folder to the inputs of the target',
    ]);
    expect(unwatchedReads(DEMO_TASK, new Map(), DEMO)).toHaveLength(3);
  });

  it('[TTI-05] a read that the base already has is old, and a read in a new or changed file is new', () => {
    const reads = [{ by: 'packages/other/test/c.ts', file: 'docs/page.md' }];
    expect(newReads(reads, DEMO, DEMO.textOf)).toStrictEqual([]);
    expect(newReads(reads, DEMO, () => '')).toStrictEqual(reads);
  });

  it('[TTI-06] an Nx output with no task plans is an error', () => {
    expect(() => plansOf({ graph: {} })).toThrow('nx printed no task plans');
    expect(() => plansOf('text')).toThrow('nx printed no task plans');
    expect(plansOf({ taskPlans: { 'a:test': ['x', 1], 'b:test': null } })).toStrictEqual(
      new Map([
        ['a:test', ['x']],
        ['b:test', []],
      ]),
    );
  });
});

describe('the plans that Nx makes for the test targets of this repository', () => {
  const tracked = trackedFiles();
  const known = new Set(tracked);
  const files: SourceFiles = { has: (file) => known.has(file), textOf: read };
  const groups = toolGroups(tracked);
  const packages = packageTestTasks(cachedTestProjects(tracked), tracked);
  let plans: TaskPlans = new Map();

  beforeAll(() => {
    const names = groups.map(({ task }) => task.slice(TOOLS.length + 1));
    plans = taskPlans(REPOSITORY_ROOT, ['test', ...names]);
  }, NX_TIMEOUT_MS);

  it('[TTI-07] each tools group watches each file under tools outside the scripts', () => {
    expect(groups.length).toBeGreaterThan(1);
    const own = tracked.filter((file) => file.startsWith(`${TOOLS}/`) && !file.startsWith(SCRIPTS));
    const unwatched = groups.flatMap(({ task }) =>
      own
        .filter((file) => !planWatches(plans.get(task) ?? [], file))
        .map((file) => `${task}: ${file}`),
    );
    expect(unwatched).toStrictEqual([]);
  });

  it('[TTI-08] each tools group watches each file that its specs read, also through other modules', () => {
    expect(groups.filter(({ specs }) => specs.length === 0)).toStrictEqual([]);
    const problems = groups.flatMap((group) =>
      unwatchedReads(group, plans, files).map((found) => readProblem(group.task, found)),
    );
    expect(problems).toStrictEqual([]);
  });

  it('[TTI-09] a read that this branch adds to the specs of a package, and that no input holds, is printed as a note', () => {
    expect(packages.map(({ task }) => task)).toContain('core:test');
    expect(packages.filter(({ task }) => !plans.has(task))).toStrictEqual([]);
    const main = branchBase();
    const baseText = (file: string): string => {
      const base = main.textOf(file);
      return base.kind === 'text' ? base.text : '';
    };
    const problems = packages.flatMap((entry) =>
      newReads(unwatchedReads(entry, plans, files), files, baseText).map((found) =>
        readProblem(entry.task, found),
      ),
    );
    if (problems.length > 0) process.stderr.write(`NOTE ${problems.join('\nNOTE ')}\n`);
  });
});

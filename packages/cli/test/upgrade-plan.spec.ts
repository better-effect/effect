import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, readlink } from 'node:fs/promises';
import { join } from 'node:path';
import { causeOf, run } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Fs, Io, Ports } from '../src/ports.ts';
import { buildReport } from '../src/report.ts';
import type { CheckResult } from '../src/types.ts';
import { DEFAULT_STAGES, upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { planFailureLine, runPlan } from '../src/upgrade/plan.ts';
import { PLAN_FOLDER_PREFIX } from '../src/upgrade/workspace.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  realPorts,
  writeTree,
} from './support/project.ts';

afterAll(cleanupProjects);

const WORKSPACE = ['core', 'wire', 'cache', 'schedule', 'test'];

const EFFECT_SITE = [
  "import { Effect } from 'effect';",
  'export const load = (url: string) => Effect.tryPromise(() => fetch(url));',
  '',
].join('\n');

const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  JSON.stringify({ name: 'sample', type: 'module', engines: { node: '>=20' }, dependencies });

const FILES: Readonly<Record<string, string>> = {
  'package.json': manifest({ effect: '3.0.0' }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'tsconfig.json': FIXTURE_TSCONFIG,
  'src/index.ts': EFFECT_SITE,
  'src/other.ts': 'export const other = 1;\n',
};

const PLAIN_FILES: Readonly<Record<string, string>> = {
  ...FILES,
  'package.json': manifest({}),
  'src/index.ts': 'export const x = 1;\n',
};

interface Row {
  readonly file: string;
  readonly change: 'added' | 'changed' | 'removed';
  readonly sites: number;
}

const row = (file: string, change: Row['change'], sites = 0): Row => ({ file, change, sites });

const SETUP_CHANGES: readonly Row[] = [
  row('.gitignore', 'added'),
  row('package.json', 'changed'),
  row('src/config.ts', 'added'),
  row('src/deps.ts', 'added'),
  row('src/ops/.gitkeep', 'added'),
  row('src/policies.ts', 'added'),
];

const CHANGES: readonly Row[] = [
  row('.gitignore', 'added'),
  row('airlocks/unknown.ts', 'added'),
  row('package.json', 'changed'),
  row('src/config.ts', 'added'),
  row('src/deps.ts', 'added'),
  row('src/index.ts', 'changed', 1),
  row('src/ops/.gitkeep', 'added'),
  row('src/policies.ts', 'added'),
];

const byFile = (rows: readonly Row[]): readonly Row[] =>
  rows.toSorted((a, b) => (a.file < b.file ? -1 : 1));

const BY_OUTCOME = { exact: 0, inferred: 1, defaulted: 0, fallback: 0 };

const IGNORE_NOTE =
  'plan: upgrade leaves .gitignore unchanged if a pattern already ignores be-check.jsonl';

const CLEAN_CHECK: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

const SAME_STAGE_SET: Partial<UpgradeStages> = {
  repair: async () =>
    Promise.resolve({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    }),
  check: async () => Promise.resolve(CLEAN_CHECK),
};

const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

interface Project {
  readonly top: string;
  readonly dir: string;
}

async function project(
  files: Readonly<Record<string, string>> = FILES,
  outside: Readonly<Record<string, string>> = {},
): Promise<Project> {
  const top = await makeProject({});
  const dir = join(top, 'proj');
  await mkdir(join(dir, '.git'), { recursive: true });
  await writeTree(dir, files);
  await writeTree(top, outside);
  await linkWorkspace(dir, WORKSPACE);
  return { top, dir };
}

async function realStages(overrides: Partial<UpgradeStages> = {}): Promise<Partial<UpgradeStages>> {
  const plugin = await loadRealPlugin();
  return {
    codemod: async (options, ports) => valueOfOp(runCodemod({ ...options, plugin }, ports)),
    ...overrides,
  };
}

async function realOptions(
  dir: string,
  overrides: Partial<UpgradeStages> = {},
): Promise<UpgradeOptions> {
  return {
    cwd: dir,
    install: false,
    bench: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    stages: await realStages(overrides),
  };
}

async function optionsFor(
  dir: string,
  overrides: Partial<UpgradeStages> = {},
): Promise<UpgradeOptions> {
  return { ...(await realOptions(dir, overrides)), install: true, bench: true, plan: 'json' };
}

async function tree(root: string, relative = ''): Promise<Readonly<Record<string, string>>> {
  const found: Record<string, string> = {};
  for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      found[`${path}/`] = 'dir';
      Object.assign(found, await tree(root, path));
    } else if (entry.isSymbolicLink()) found[path] = `link ${await readlink(join(root, path))}`;
    else
      found[path] = createHash('sha256')
        .update(await readFile(join(root, path)))
        .digest('hex');
  }
  return found;
}

async function snapshot({ top, dir }: Project): Promise<unknown> {
  return { files: await tree(dir), parent: (await readdir(top)).toSorted() };
}

function changeKind(before: string | undefined, after: string | undefined): string {
  if (before === undefined) return 'added';
  if (after === undefined) return 'removed';
  return 'changed';
}

function changesBetween(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): readonly { file: string; change: string }[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(
      (file) =>
        !file.endsWith('/') && !file.startsWith('be-migration/') && before[file] !== after[file],
    )
    .toSorted()
    .map((file) => ({ file, change: changeKind(before[file], after[file]) }));
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? new Map<string, unknown>(Object.entries(value)).get(key)
    : undefined;
}

const keysOf = (value: unknown): readonly string[] =>
  typeof value === 'object' && value !== null ? Object.keys(value) : [];

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const parse = (text: string): unknown => JSON.parse(text);

async function json(dir: string, path: string): Promise<unknown> {
  return parse(await readFile(join(dir, path), 'utf8'));
}

const SECTIONS = ['dependencies', 'devDependencies'];

const dependencyRows = (
  value: unknown,
): readonly { name: string; version: unknown; dev: boolean }[] =>
  SECTIONS.flatMap((section) =>
    Object.entries(field(value, section) ?? {}).map(([name, version]: [string, unknown]) => ({
      name,
      version,
      dev: section === 'devDependencies',
    })),
  );

function packageChanges(before: unknown, after: unknown): unknown {
  const old = dependencyRows(before);
  const next = dependencyRows(after);
  const lacks = (rows: typeof old, name: string): boolean =>
    rows.every((entry) => entry.name !== name);
  return {
    added: next
      .filter((entry) => lacks(old, entry.name))
      .toSorted((a, b) => (a.name < b.name ? -1 : 1)),
    removed: old
      .filter((entry) => lacks(next, entry.name))
      .toSorted((a, b) => (a.name < b.name ? -1 : 1))
      .map(({ name, version }) => ({ name, version })),
  };
}

interface Planned {
  readonly exitCode: number;
  readonly plan: unknown;
}

async function planOf(options: UpgradeOptions, ports: Ports = PORTS): Promise<Planned> {
  const result = await valueOfOp(runPlan(options, ports, 'json'));
  return { exitCode: result.exitCode, plan: parse(result.text) };
}

interface Captured {
  readonly io: Io;
  readonly out: string[];
}

function capture(cwd: string): Captured {
  const out: string[] = [];
  const io: Io = {
    ...PORTS,
    cwd,
    out: (text) => {
      out.push(text);
    },
    err: () => undefined,
  };
  return { io, out };
}

const withFs = (overrides: Partial<Fs>): Ports => ({ ...PORTS, fs: { ...nodeFs, ...overrides } });

const inCopy = (path: string): boolean => path.includes(PLAN_FOLDER_PREFIX);

describe('upgrade --plan', () => {
  it(
    '[UPLN-01] UP-01 the text plan lists what a run would do and writes nothing',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);
      const c = capture(sample.dir);

      const code = await valueOfOp(main(['upgrade', '--plan'], c.io));

      const text = c.out.join('');
      expect(code).toBe(0);
      expect(text.trimStart().startsWith('{')).toBe(false);
      const parts = [
        ...CHANGES.map((entry) => entry.file),
        'MG-01',
        '@better-effect/core',
        '@better-effect/wire',
        'effect',
        '3.0.0',
      ];
      expect(parts.filter((part) => !text.includes(part))).toStrictEqual([]);
      const generated = ['airlocks/unknown.ts', 'src/policies.ts'];
      expect(generated.filter((path) => text.split(path).length < 3)).toStrictEqual([]);
      for (const [outcome, count] of Object.entries(BY_OUTCOME)) {
        expect(text).toMatch(new RegExp(`${outcome}\\D+${String(count)}`, 'u'));
      }
      expect(text).toMatch(/install/iu);
      expect(text.endsWith('\n')).toBe(true);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-02] UP-02 --json prints one object with a fixed key order and the same bytes on a rerun',
    async () => {
      const sample = await project();
      const first = capture(sample.dir);
      const second = capture(sample.dir);

      expect(await valueOfOp(main(['upgrade', '--plan', '--json'], first.io))).toBe(0);
      expect(await valueOfOp(main(['upgrade', '--plan', '--json'], second.io))).toBe(0);

      const text = first.out.join('');
      const plan = parse(text);
      expect(second.out.join('')).toBe(text);
      expect(keysOf(plan)).toStrictEqual([
        'files',
        'sites',
        'groups',
        'packages',
        'generated',
        'notes',
      ]);
      expect(keysOf(field(plan, 'sites'))).toStrictEqual(['total', 'byOutcome']);
      expect(keysOf(listOf(field(plan, 'files'))[0])).toStrictEqual(['file', 'change', 'sites']);
      expect(field(plan, 'files')).toStrictEqual(CHANGES);
      expect(field(plan, 'sites')).toStrictEqual({ total: 1, byOutcome: BY_OUTCOME });
      expect(field(plan, 'groups')).toStrictEqual({ 'MG-01': 1 });
      const anyVersion: unknown = expect.any(String);
      expect(field(plan, 'packages')).toStrictEqual({
        added: [
          { name: '@better-effect/core', version: anyVersion, dev: false },
          { name: '@better-effect/wire', version: anyVersion, dev: false },
        ],
        removed: [{ name: 'effect', version: '3.0.0' }],
      });
      expect(field(plan, 'generated')).toStrictEqual({
        airlocks: ['airlocks/unknown.ts'],
        helpers: [],
        policies: 'src/policies.ts',
      });
      expect(field(plan, 'notes')).toContain(IGNORE_NOTE);
      expect(listOf(field(plan, 'notes')).filter((note) => typeof note !== 'string')).toStrictEqual(
        [],
      );

      const existingPolicies = await project({
        ...FILES,
        'src/policies.ts': 'export const policies = [] as const;\n',
      });
      const existingPlan = await planOf(await optionsFor(existingPolicies.dir));
      expect(existingPlan.exitCode).toBe(0);
      expect(field(existingPlan.plan, 'generated')).toStrictEqual({
        airlocks: ['airlocks/unknown.ts'],
        helpers: [],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-03] UP-03 the plan names the files, generated paths and packages of the real run',
    async () => {
      const planned = await project();
      const real = await project();
      const before = await tree(real.dir);
      const manifestBefore = await json(real.dir, 'package.json');

      const { exitCode, plan } = await planOf(await optionsFor(planned.dir, SAME_STAGE_SET));
      const code = await valueOfOp(upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS));

      expect(exitCode).toBe(0);
      expect(code).toBe(0);
      expect(
        listOf(field(plan, 'files')).map((entry) => ({
          file: field(entry, 'file'),
          change: field(entry, 'change'),
        })),
      ).toStrictEqual(changesBetween(before, await tree(real.dir)));
      const report = await json(real.dir, 'be-migration/report.json');
      expect(field(plan, 'generated')).toStrictEqual(field(report, 'generated'));
      expect(field(plan, 'packages')).toStrictEqual(
        packageChanges(manifestBefore, await json(real.dir, 'package.json')),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-04] UP-03 a file that a stage removes is listed as removed',
    async () => {
      const sample = await project();
      const plugin = await loadRealPlugin();
      const options = await optionsFor(sample.dir, {
        codemod: async (input, ports) => {
          const result = await valueOfOp(runCodemod({ ...input, plugin }, ports));
          await ports.fs.remove(join(input.cwd, 'src', 'other.ts'));
          return result;
        },
      });

      const { exitCode, plan } = await planOf(options);

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(
        byFile([...CHANGES, row('src/other.ts', 'removed')]),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-05] UP-03 a wildcard ignore pattern lists .gitignore and warns that upgrade may leave it',
    async () => {
      const sample = await project({ ...FILES, '.gitignore': 'node_modules/\n*.jsonl\n' });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      expect(listOf(field(plan, 'files'))[0]).toStrictEqual(row('.gitignore', 'changed'));
      expect(field(plan, 'notes')).toContain(IGNORE_NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-06] UP-03 an exact ignore line needs no change and no warning',
    async () => {
      const sample = await project({
        ...FILES,
        '.gitignore': 'node_modules/\r\nbe-check.jsonl\r\n',
      });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(CHANGES.slice(1));
      expect(field(plan, 'notes')).not.toContain(IGNORE_NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-07] UP-04 uncommitted and untracked files count, and a dirty tree does not stop the plan',
    async () => {
      const sample = await project({ ...FILES, 'src/untracked.ts': EFFECT_SITE });
      const dirty: Ports = {
        ...PORTS,
        git: {
          isClean: async () => Promise.resolve(false),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir), dirty);

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(
        byFile([...CHANGES, row('src/untracked.ts', 'changed', 1)]),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-08] UP-05 a project without Effect code lists only the setup and dependency edits',
    async () => {
      const sample = await project(PLAIN_FILES);
      const real = await project(PLAIN_FILES);
      const manifestBefore = await json(real.dir, 'package.json');

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir, SAME_STAGE_SET));
      await valueOfOp(upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS));

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(SETUP_CHANGES);
      expect(field(plan, 'sites')).toStrictEqual({
        total: 0,
        byOutcome: { exact: 0, inferred: 0, defaulted: 0, fallback: 0 },
      });
      expect(field(plan, 'groups')).toStrictEqual({});
      expect(field(plan, 'packages')).toStrictEqual(
        packageChanges(manifestBefore, await json(real.dir, 'package.json')),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-09] UP-07 an existing be-migration folder stays byte-identical and is not read as the result',
    async () => {
      const sample = await project({
        ...FILES,
        'be-migration/report.json': '{"summary":{"sites":99}}\n',
        'be-migration/notes.txt': 'kept\n',
      });
      const before = await snapshot(sample);

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      expect(field(field(plan, 'sites'), 'total')).toBe(1);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-10] UP-08 a tsconfig that extends a file above the project plans the sites of the real run',
    async () => {
      const files = {
        ...FILES,
        'tsconfig.json': JSON.stringify({ extends: '../base.json', include: ['src', 'airlocks'] }),
      };
      const planned = await project(files, { 'base.json': FIXTURE_TSCONFIG });
      const real = await project(files, { 'base.json': FIXTURE_TSCONFIG });

      const { exitCode, plan } = await planOf(await optionsFor(planned.dir, SAME_STAGE_SET));
      await valueOfOp(upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS));

      const report = await json(real.dir, 'be-migration/report.json');
      expect(exitCode).toBe(0);
      expect(field(plan, 'sites')).toStrictEqual({
        total: field(field(report, 'summary'), 'sites'),
        byOutcome: field(field(report, 'summary'), 'byOutcome'),
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

interface FailedRun {
  readonly exitCode: number;
  readonly text: string;
}

async function failedPlan(sample: Project, overrides: Partial<UpgradeStages>): Promise<FailedRun> {
  const read: string[] = [];
  const ports = withFs({
    readText: async (path) => {
      read.push(path);
      return nodeFs.readText(path);
    },
  });
  const before = await snapshot(sample);

  const result = await valueOfOp(runPlan(await optionsFor(sample.dir, overrides), ports, 'text'));

  expect(read.filter((path) => /(?:report|upgrade)\.json$/u.test(path))).toStrictEqual([]);
  expect(await snapshot(sample)).toStrictEqual(before);
  return result;
}

const failureText = (reason: string): string => `plan: the run on the copy failed: ${reason}\n`;

type Point = 'copy' | 'first scan' | 'second scan';

interface Cancelled {
  readonly outcome: unknown;
  readonly reason: Error;
  readonly before: unknown;
  readonly after: unknown;
}

async function cancelledAt(point: Point): Promise<Cancelled> {
  const sample = await project();
  const before = await snapshot(sample);
  const controller = cancellation();
  const reason = new Error(`stopped during the ${point}`);
  let reported = false;
  const stopWhen = (hit: boolean): void => {
    if (hit) controller.abort(reason);
  };
  const ports = withFs({
    writeText: async (path, content) => {
      stopWhen(point === 'copy' && inCopy(path));
      return nodeFs.writeText(path, content);
    },
    readText: async (path) => {
      const scanned = point === 'first scan' || (point === 'second scan' && reported);
      stopWhen(scanned && inCopy(path));
      return nodeFs.readText(path);
    },
  });
  const options = await optionsFor(sample.dir, {
    writeReport: async (...args) => {
      const written = await DEFAULT_STAGES.writeReport(...args);
      reported = true;
      return written;
    },
  });

  const result = await run(runPlan(options, ports, 'json', { signal: controller.signal }));

  return {
    outcome: result.kind === 'ok' ? result.value : causeOf(result),
    reason,
    before,
    after: await snapshot(sample),
  };
}

describe('upgrade --plan when the run on the copy fails', () => {
  it(
    '[UPLN-11] UP-10 a preflight refusal keeps its exit code and names its problem on one line',
    async () => {
      const files = Object.fromEntries(
        Object.entries(FILES).filter(([name]) => name !== 'package.json'),
      );
      const sample = await project(files);
      const plain = await project(files);
      const refused = await valueOfOp(upgrade(await realOptions(plain.dir), PORTS));
      const result = await failedPlan(sample, {});
      const before = await snapshot(sample);
      const out: string[] = [];
      const err: string[] = [];
      const io: Io = {
        ...PORTS,
        cwd: sample.dir,
        out: (text) => out.push(text),
        err: (text) => err.push(text),
      };
      const code = await valueOfOp(main(['upgrade', '--plan'], io));

      expect(result).toStrictEqual({
        exitCode: refused,
        text: failureText('package.json was not found in the project root.'),
      });
      expect(code).toBe(refused);
      expect(out).toStrictEqual([]);
      expect(err).toStrictEqual([failureText('package.json was not found in the project root.')]);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-12] UP-10 a stage that throws ends with exit 7 and its message on one line',
    async () => {
      const result = await failedPlan(await project(), {
        compose: async () => Promise.reject(new Error('compose broke\n  at step two')),
      });

      expect(result).toStrictEqual({
        exitCode: ExitCode.INTERNAL,
        text: failureText('compose broke / at step two'),
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-13] UP-10 a report problem ends with exit 7 and names the problem',
    async () => {
      const result = await failedPlan(await project(), {
        buildReport: (parts) => ({ ...buildReport(parts), problems: ['x', 'y'] }),
      });

      expect(result).toStrictEqual({ exitCode: ExitCode.INTERNAL, text: failureText('x; y') });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-14] UP-10 a refused process start reaches the same line',
    async () => {
      const result = await failedPlan(await project(), {
        codemod: async (options, ports) => {
          await ports.exec.run('npm', ['install'], options.cwd);
          return valueOfOp(runCodemod(options, ports));
        },
      });

      expect(result).toStrictEqual({
        exitCode: ExitCode.INTERNAL,
        text: failureText('plan: refused to start npm'),
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-15] UP-10 a copy that cannot be made prints its own message alone and changes nothing',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);

      const result = await valueOfOp(
        runPlan(await optionsFor(sample.dir), withFs({ realpath: undefined }), 'text'),
      );

      expect(result).toStrictEqual({
        exitCode: ExitCode.INTERNAL,
        text: 'plan: cannot confirm containment: the file system has no realpath\n',
      });
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UPLN-16] UP-10 a failure without a recorded reason names the exit code', () => {
    expect(planFailureLine(ExitCode.INTERNAL, undefined)).toBe(
      'plan: the run on the copy failed: exit code 7',
    );
  });

  it('[UPLN-17] UP-10 a reason of several lines becomes one line and keeps every word', () => {
    const reason = ' first  \r\n second\n\tthird\u2028fourth\n';

    expect(planFailureLine(ExitCode.INTERNAL, reason)).toBe(
      'plan: the run on the copy failed: first / second / third / fourth',
    );
  });

  it(
    '[UPLN-19] UP-10 a cancellation while copying or scanning keeps its reason and drops the copy',
    async () => {
      const points: readonly Point[] = ['copy', 'first scan', 'second scan'];
      for (const point of points) {
        const { outcome, reason, before, after } = await cancelledAt(point);

        expect(outcome, point).toBe(reason);
        expect(after, point).toStrictEqual(before);
      }

      const sample = await project();
      const before = await snapshot(sample);
      const controller = cancellation();
      const reason = new Error('stopped during compose');
      const stages: string[] = [];
      const copies: string[] = [];
      const ports = withFs({
        createDir: async (path) => {
          copies.push(path);
          return nodeFs.createDir?.(path) ?? Promise.resolve(false);
        },
      });
      const options = await optionsFor(sample.dir, {
        compose: async () => {
          stages.push('compose');
          controller.abort(reason);
          return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
        },
        generate: async () => {
          stages.push('generate');
          return Promise.resolve([]);
        },
      });
      const outcome = await run(runPlan(options, ports, 'json', { signal: controller.signal }));

      expect(outcome.kind === 'ok' ? outcome.value : causeOf(outcome)).toBe(reason);
      expect(stages).toStrictEqual(['compose']);
      expect(copies.some(inCopy)).toBe(true);
      expect(await Promise.all(copies.map(async (path) => nodeFs.exists(path)))).toStrictEqual(
        copies.map(() => false),
      );
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-20] UP-10 a read that fails after the writes gives its message alone, and a retry works',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);
      let reported = false;
      const ports = withFs({
        readText: async (path) =>
          reported && inCopy(path) && path.endsWith('other.ts')
            ? Promise.reject(new Error('read broke'))
            : nodeFs.readText(path),
      });
      const options = await optionsFor(sample.dir, {
        writeReport: async (...args) => {
          const written = await DEFAULT_STAGES.writeReport(...args);
          reported = true;
          return written;
        },
      });

      const failed = await valueOfOp(runPlan(options, ports, 'text'));

      expect(failed).toStrictEqual({ exitCode: ExitCode.INTERNAL, text: 'read broke\n' });
      expect(await snapshot(sample)).toStrictEqual(before);
      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));
      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(CHANGES);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-21] UP-02 two previews of one project at once do not see each other',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);

      const plugin = await loadRealPlugin();
      const one = await optionsFor(sample.dir, {
        codemod: async (input, ports) => {
          const result = await valueOfOp(runCodemod({ ...input, plugin }, ports));
          await ports.fs.remove(join(input.cwd, 'src', 'other.ts'));
          return result;
        },
      });
      const other = await optionsFor(sample.dir);

      const [first, second] = await Promise.all([planOf(one), planOf(other)]);

      expect(first.exitCode).toBe(0);
      expect(second.exitCode).toBe(0);
      expect(field(first.plan, 'files')).toStrictEqual(
        byFile([...CHANGES, row('src/other.ts', 'removed')]),
      );
      expect(field(second.plan, 'files')).toStrictEqual(CHANGES);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('upgrade --plan notes', () => {
  it(
    '[UPLN-18] UP-12 type errors do not change the exit code, and one note names the omitted stages',
    async () => {
      const sample = await project({ ...FILES, 'src/bad.ts': "export const n: number = 'x';\n" });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      const stages = ['repair', 'check', 'format', 'polish', 'harness'];
      const naming = listOf(field(plan, 'notes'))
        .map(String)
        .filter((note) => stages.every((stage) => note.includes(stage)));
      expect(naming.map(() => 'named')).toStrictEqual(['named']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

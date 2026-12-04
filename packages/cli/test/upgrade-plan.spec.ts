import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, readlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { buildReport } from '../src/report.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { nodeFs } from '../src/node-ports.ts';
import type { Fs, Io, Ports } from '../src/ports.ts';
import { planFailureLine, runPlan } from '../src/upgrade/plan.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import type { CheckResult } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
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

const CHANGES = [
  { file: 'airlocks/unknown.ts', change: 'added', sites: 0 },
  { file: 'package.json', change: 'changed', sites: 0 },
  { file: 'src/index.ts', change: 'changed', sites: 1 },
];

const BY_OUTCOME = { exact: 0, inferred: 1, defaulted: 0, fallback: 0 };

const CLEAN_CHECK: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

const SAME_STAGE_SET: Partial<UpgradeStages> = {
  repair: () =>
    Promise.resolve({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    }),
  check: () => Promise.resolve(CLEAN_CHECK),
};

const PORTS: Ports = {
  ...realPorts,
  git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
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
  return { codemod: (options, ports) => runCodemod({ ...options, plugin }, ports), ...overrides };
}

async function realOptions(
  dir: string,
  overrides: Partial<UpgradeStages> = {},
): Promise<UpgradeOptions> {
  return {
    cwd: dir,
    install: false,
    bench: false,
    gate: false,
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
    if (entry.isDirectory()) Object.assign(found, await tree(root, path));
    else if (entry.isSymbolicLink()) found[path] = `link ${await readlink(join(root, path))}`;
    else
      found[path] = createHash('sha256')
        .update(await readFile(join(root, path)))
        .digest('hex');
  }
  return found;
}

async function snapshot({ top, dir }: Project): Promise<unknown> {
  return { files: await tree(dir), parent: (await readdir(top)).sort() };
}

function changesBetween(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): readonly { file: string; change: string }[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((file) => !file.startsWith('be-migration/') && before[file] !== after[file])
    .sort((a, b) => a.localeCompare(b))
    .map((file) => ({
      file,
      change:
        before[file] === undefined ? 'added' : after[file] === undefined ? 'removed' : 'changed',
    }));
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? new Map<string, unknown>(Object.entries(value)).get(key)
    : undefined;
}

const keysOf = (value: unknown): readonly string[] =>
  typeof value === 'object' && value !== null ? Object.keys(value) : [];

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const parse = (text: string): unknown => JSON.parse(text) as unknown;

const filesOf = (plan: unknown): readonly unknown[] =>
  [...listOf(field(plan, 'files'))].sort((a, b) =>
    String(field(a, 'file')).localeCompare(String(field(b, 'file'))),
  );

const notesOf = (plan: unknown): string => listOf(field(plan, 'notes')).map(String).join('\n');

async function planOf(
  options: UpgradeOptions,
  ports: Ports = PORTS,
): Promise<{ readonly exitCode: number; readonly plan: unknown }> {
  const result = await runPlan(options, ports, 'json');
  return { exitCode: result.exitCode, plan: parse(result.text) };
}

interface Captured {
  readonly io: Io;
  readonly out: string[];
  readonly err: string[];
}

function capture(cwd: string): Captured {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = {
    ...PORTS,
    cwd,
    out: (text) => {
      out.push(text);
    },
    err: (text) => {
      err.push(text);
    },
  };
  return { io, out, err };
}

const withFs = (overrides: Partial<Fs>): Ports => ({ ...PORTS, fs: { ...nodeFs, ...overrides } });

const nodeCreateDir = (path: string): Promise<boolean> =>
  nodeFs.createDir === undefined
    ? Promise.reject(new Error('the Node Fs has no createDir'))
    : nodeFs.createDir(path);

const nodeLink = (target: string, path: string): Promise<void> =>
  nodeFs.link === undefined
    ? Promise.reject(new Error('the Node Fs has no link'))
    : nodeFs.link(target, path);

describe('upgrade --plan', () => {
  it(
    '[UP-01] the text plan lists what a run would do and writes nothing',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);
      const c = capture(sample.dir);

      const code = await main(['upgrade', '--plan'], c.io);

      const text = c.out.join('');
      expect(code).toBe(0);
      for (const part of ['src/index.ts', 'package.json', 'airlocks/unknown.ts', 'MG-01']) {
        expect(text).toContain(part);
      }
      expect(text).toContain('@better-effect/core');
      expect(text).toContain('effect');
      for (const [outcome, count] of Object.entries(BY_OUTCOME)) {
        expect(text).toMatch(new RegExp(`${outcome}\\D+${String(count)}`, 'u'));
      }
      expect(text).toMatch(/install/iu);
      expect(await snapshot(sample)).toEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-02] --json prints one object with a fixed key order and the same bytes on a rerun',
    async () => {
      const sample = await project();
      const first = capture(sample.dir);
      const second = capture(sample.dir);

      expect(await main(['upgrade', '--plan', '--json'], first.io)).toBe(0);
      expect(await main(['upgrade', '--plan', '--json'], second.io)).toBe(0);

      const text = first.out.join('');
      const plan = parse(text);
      expect(second.out.join('')).toBe(text);
      expect(keysOf(plan)).toEqual(['files', 'sites', 'groups', 'packages', 'generated', 'notes']);
      expect(keysOf(field(plan, 'sites'))).toEqual(['total', 'byOutcome']);
      expect(keysOf(listOf(field(plan, 'files'))[0])).toEqual(['file', 'change', 'sites']);
      expect(filesOf(plan)).toEqual(CHANGES);
      expect(field(plan, 'sites')).toEqual({ total: 1, byOutcome: BY_OUTCOME });
      expect(field(plan, 'groups')).toEqual({ 'MG-01': 1 });
      const anyVersion: unknown = expect.any(String);
      expect(field(plan, 'packages')).toEqual({
        added: [{ name: '@better-effect/core', version: anyVersion, dev: false }],
        removed: [{ name: 'effect', version: '3.0.0' }],
      });
      expect(field(plan, 'generated')).toEqual({ airlocks: ['airlocks/unknown.ts'], helpers: [] });
      for (const note of listOf(field(plan, 'notes'))) expect(typeof note).toBe('string');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-03] the plan names the files, generated modules and packages of the real run',
    async () => {
      const planned = await project();
      const real = await project();
      const before = await tree(real.dir);

      const { exitCode, plan } = await planOf(await optionsFor(planned.dir, SAME_STAGE_SET));
      const code = await upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS);

      expect(exitCode).toBe(0);
      expect(code).toBe(0);
      const changes = changesBetween(before, await tree(real.dir));
      expect(
        filesOf(plan).map((entry) => ({
          file: field(entry, 'file'),
          change: field(entry, 'change'),
        })),
      ).toEqual(changes);
      expect(field(field(plan, 'generated'), 'airlocks')).toEqual(
        changes.filter((entry) => entry.file.startsWith('airlocks/')).map((entry) => entry.file),
      );
      const written = parse(await readFile(join(real.dir, 'package.json'), 'utf8'));
      expect(
        listOf(field(field(plan, 'packages'), 'added')).map((entry) => field(entry, 'name')),
      ).toEqual(keysOf(field(written, 'dependencies')));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-03] a file that a stage removes is listed as removed',
    async () => {
      const sample = await project();
      const plugin = await loadRealPlugin();
      const options = await optionsFor(sample.dir, {
        codemod: async (input, ports) => {
          const result = await runCodemod({ ...input, plugin }, ports);
          await ports.fs.remove(join(input.cwd, 'src', 'other.ts'));
          return result;
        },
      });

      const { exitCode, plan } = await planOf(options);

      expect(exitCode).toBe(0);
      expect(filesOf(plan)).toContainEqual({ file: 'src/other.ts', change: 'removed', sites: 0 });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-04] uncommitted and untracked files count, and a dirty tree does not stop the plan',
    async () => {
      const sample = await project({ ...FILES, 'src/untracked.ts': EFFECT_SITE });
      const dirty: Ports = {
        ...PORTS,
        git: { isClean: () => Promise.resolve(false), headSha: () => Promise.resolve('abc1234') },
      };

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir), dirty);

      expect(exitCode).toBe(0);
      expect(filesOf(plan)).toContainEqual({
        file: 'src/untracked.ts',
        change: 'changed',
        sites: 1,
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-05] a project without Effect code gives an empty plan',
    async () => {
      const sample = await project({
        ...FILES,
        'package.json': manifest({}),
        'src/index.ts': 'export const x = 1;\n',
      });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toEqual([]);
      expect(field(plan, 'sites')).toEqual({
        total: 0,
        byOutcome: { exact: 0, inferred: 0, defaulted: 0, fallback: 0 },
      });
      expect(field(plan, 'groups')).toEqual({});
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-07] an existing be-migration folder stays byte-identical and is not read as the result',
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
      expect(await snapshot(sample)).toEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-08] a tsconfig that extends a file above the project plans the sites of the real run',
    async () => {
      const files = {
        ...FILES,
        'tsconfig.json': JSON.stringify({ extends: '../base.json', include: ['src', 'airlocks'] }),
      };
      const planned = await project(files, { 'base.json': FIXTURE_TSCONFIG });
      const real = await project(files, { 'base.json': FIXTURE_TSCONFIG });

      const { exitCode, plan } = await planOf(await optionsFor(planned.dir, SAME_STAGE_SET));
      await upgrade(await realOptions(real.dir, SAME_STAGE_SET), PORTS);

      const report = parse(await readFile(join(real.dir, 'be-migration', 'report.json'), 'utf8'));
      expect(exitCode).toBe(0);
      expect(field(field(plan, 'sites'), 'byOutcome')).toEqual(
        field(field(report, 'summary'), 'byOutcome'),
      );
      expect(field(field(plan, 'sites'), 'total')).toBe(field(field(report, 'summary'), 'sites'));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-09] a parent that takes no new folder sends the copy to the system temp folder',
    async () => {
      const sample = await project();
      const asked: string[] = [];
      const ports = withFs({
        createDir: (path) => {
          asked.push(dirname(path));
          return dirname(path) === sample.top
            ? Promise.reject(new Error('EACCES: read-only parent'))
            : nodeCreateDir(path);
        },
      });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir), ports);

      expect(exitCode).toBe(0);
      expect(asked).toEqual([sample.top, tmpdir()]);
      expect(notesOf(plan)).toMatch(/outside the project may not resolve/u);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UP-09] with no folder to copy into, the plan ends with exit 7 and one line', async () => {
    const sample = await project();
    const before = await snapshot(sample);
    const ports = withFs({ createDir: () => Promise.reject(new Error('EACCES: no folder here')) });

    const result = await runPlan(await optionsFor(sample.dir), ports, 'text');

    expect(result.exitCode).toBe(ExitCode.INTERNAL);
    expect(result.text.trimEnd().split('\n')).toHaveLength(1);
    expect(result.text).toContain('EACCES: no folder here');
    expect(await snapshot(sample)).toEqual(before);
  });
});

interface FailedRun {
  readonly exitCode: number;
  readonly text: string;
}

async function failedPlan(sample: Project, overrides: Partial<UpgradeStages>): Promise<FailedRun> {
  const read: string[] = [];
  const ports = withFs({
    readText: (path) => {
      read.push(path);
      return nodeFs.readText(path);
    },
  });
  const before = await snapshot(sample);

  const result = await runPlan(await optionsFor(sample.dir, overrides), ports, 'text');

  expect(read.filter((path) => /(?:report|upgrade)\.json$/u.test(path))).toEqual([]);
  expect(await snapshot(sample)).toEqual(before);
  return result;
}

const failureText = (reason: string): string => `plan: the run on the copy failed: ${reason}\n`;

describe('upgrade --plan when the run on the copy fails', () => {
  it(
    '[UP-10] a preflight refusal keeps its exit code and names its problem on one line',
    async () => {
      const files = Object.fromEntries(
        Object.entries(FILES).filter(([name]) => name !== 'package.json'),
      );
      const sample = await project(files);
      const plain = await project(files);
      const refused = await upgrade(await realOptions(plain.dir), PORTS);
      const result = await failedPlan(sample, {});

      expect(result.exitCode).toBe(refused);
      expect(result.text).toBe(failureText('package.json was not found in the project root.'));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-10] a stage that throws ends with exit 7 and its message on one line',
    async () => {
      const result = await failedPlan(await project(), {
        compose: () => Promise.reject(new Error('compose broke\n  at step two')),
      });

      expect(result).toEqual({
        exitCode: ExitCode.INTERNAL,
        text: failureText('compose broke / at step two'),
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-10] a report problem ends with exit 7 and names the problem',
    async () => {
      const result = await failedPlan(await project(), {
        buildReport: (parts) => ({ ...buildReport(parts), problems: ['x'] }),
      });

      expect(result).toEqual({ exitCode: ExitCode.INTERNAL, text: failureText('x') });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UP-10] a failure without a recorded reason names the exit code', () => {
    expect(planFailureLine(ExitCode.INTERNAL, undefined)).toBe(
      'plan: the run on the copy failed: exit code 7',
    );
  });

  it('[UP-10] a reason of several lines becomes one line and keeps every word', () => {
    const reason = ' first  \r\n second\n\tthird\u2028fourth\n';

    expect(planFailureLine(ExitCode.INTERNAL, reason)).toBe(
      'plan: the run on the copy failed: first / second / third / fourth',
    );
  });
});

describe('upgrade --plan copy and ports', () => {
  it(
    '[UP-11] the copy links node_modules and leaves out the ignored folders',
    async () => {
      const skipped = ['.git', 'dist', 'coverage', 'be-migration', '.be-plan-old', 'node_modules'];
      const sample = await project({
        ...FILES,
        '.git/HEAD': 'ref: refs/heads/main\n',
        'dist/out.ts': 'export const o = 1;\n',
        'coverage/c.ts': 'export const c = 1;\n',
        'be-migration/old.json': '{}\n',
        '.be-plan-old/x.ts': 'export const x = 1;\n',
        'node_modules/dep/index.ts': 'export const d = 1;\n',
      });
      const touched: string[] = [];
      const links: (readonly [target: string, path: string])[] = [];
      const ports = withFs({
        readText: (path) => {
          touched.push(path);
          return nodeFs.readText(path);
        },
        list: (path) => {
          touched.push(path);
          return nodeFs.list(path);
        },
        link: (target, path) => {
          links.push([target, path]);
          return nodeLink(target, path);
        },
      });

      const { exitCode } = await planOf(await optionsFor(sample.dir), ports);

      expect(exitCode).toBe(0);
      expect(links).toHaveLength(1);
      expect(links[0]?.[0]).toBe(join(sample.dir, 'node_modules'));
      expect(links[0]?.[1]).toContain(join(sample.top, '.be-plan-'));
      for (const name of skipped) {
        const folder = join(sample.dir, name);
        expect(
          touched.filter((path) => path === folder || path.startsWith(`${folder}${sep}`)),
          name,
        ).toEqual([]);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-11] a file system without link plans without the dependencies and says so',
    async () => {
      const sample = await project();

      const { exitCode, plan } = await planOf(
        await optionsFor(sample.dir),
        withFs({ link: undefined }),
      );

      expect(exitCode).toBe(0);
      expect(notesOf(plan)).toMatch(/not linked/u);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UP-12] type errors do not change the exit code, and the note names the omitted stages',
    async () => {
      const sample = await project({ ...FILES, 'src/bad.ts': "export const n: number = 'x';\n" });

      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));

      expect(exitCode).toBe(0);
      for (const stage of ['repair', 'check', 'format', 'polish', 'harness']) {
        expect(notesOf(plan)).toContain(stage);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UP-14] the Node Fs links a folder once and creates one folder at a time', async () => {
    const top = await makeProject({ 'target/a.txt': 'a\n' });
    const alias = join(top, 'alias');
    const fresh = join(top, 'fresh');

    await nodeLink(join(top, 'target'), alias);

    expect((await lstat(alias)).isSymbolicLink()).toBe(true);
    expect(await readFile(join(alias, 'a.txt'), 'utf8')).toBe('a\n');
    await expect(nodeLink(join(top, 'target'), alias)).rejects.toThrow();
    expect(await nodeCreateDir(fresh)).toBe(true);
    expect(await nodeCreateDir(fresh)).toBe(false);
    await expect(nodeCreateDir(join(top, 'missing', 'child'))).rejects.toThrow(/ENOENT/u);
    const minimal: Fs = fakeWorld().ports.fs;
    expect([minimal.link, minimal.createDir]).toEqual([undefined, undefined]);
  });

  it(
    '[UP-17] two plans started together own their own folders and leave other entries alone',
    async () => {
      const sample = await project();
      await writeTree(sample.top, {
        '.be-plan-keep/note.txt': 'keep\n',
        '.be-plan-1000/mine.txt': 'another run\n',
      });
      await writeFile(join(sample.top, '.be-plan-1'), 'a file\n');
      const planted = await tree(sample.top);
      const ports: Ports = { ...PORTS, clock: { nowMs: () => 1000 } };

      const [first, second] = await Promise.all([
        runPlan(await optionsFor(sample.dir), ports, 'json'),
        runPlan(await optionsFor(sample.dir), ports, 'json'),
      ]);

      expect(first.exitCode).toBe(0);
      expect(second).toEqual(first);
      expect(await tree(sample.top)).toEqual(planted);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

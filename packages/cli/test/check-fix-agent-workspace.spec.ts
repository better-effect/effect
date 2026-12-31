import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { NamedError, op } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import type { CheckAgentHooks } from '../src/check/fix-agent.ts';
import { nodeExec, nodeFs } from '../src/node-host.ts';
import type { PolishRequest } from '../src/polish.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import {
  AGENT_ARGS,
  AGENT_TEST_TIMEOUT_MS,
  FIXED_SOURCE,
  IGNORED_OUTPUT,
  LATE_SOURCE,
  OTHER_SOURCE,
  agentHooks,
  batchSubject,
  checkAfter,
  commitAll,
  committedFiles,
  expectBytes,
  expectNoCheckout,
  fixBatch,
  git,
  head,
  idle,
  interceptingPorts,
  isCheckout,
  lateName,
  quickPorts,
  runAgent,
  scriptedHarness,
  status,
  subjects,
} from './support/fix-agent-fixtures.ts';
import {
  FIXTURE_TSCONFIG,
  cleanupProjects,
  makeProject,
  readFileText,
  writeTree,
} from './support/project.ts';

afterAll(cleanupProjects);

class PortError extends NamedError('PortError')<{ readonly message: string }> {}

const APP = 'packages/app';
const APP_DEPENDENCIES = join('packages', 'app', 'node_modules');
const ORPHAN_RULE = '@better-effect/no-orphan-promise';
const MEBIBYTE = 1_048_576;

const compilingPorts: Ports = {
  ...quickPorts,
  exec: {
    run: async (command, args, cwd, options) =>
      args[0]?.endsWith('run-jscpd.js') === true
        ? { code: 127, stdout: '', stderr: '' }
        : nodeExec.run(command, args, cwd, options),
  },
};

const ROOT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const MEMBER_PACKAGE = JSON.stringify({ name: 'member' });

const OUTPUT_FILE_LINE =
  'check --fix: be-check.jsonl is untracked; add it to .gitignore or remove it, because step 2 rolls back with git and needs a clean tree; nothing was written';

const NAP_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const TYPED_SOURCE = [
  "import { op } from '@better-effect/core';",
  "import { store } from 'own-lib';",
  "export const main = op('main')(async () => {",
  '  await Promise.resolve();',
  '  store();',
  '});',
  '',
].join('\n');

const OWN_LIBRARY = Object.freeze({
  [`${APP}/node_modules/own-lib/package.json`]: JSON.stringify({
    name: 'own-lib',
    types: 'index.d.ts',
  }),
  [`${APP}/node_modules/own-lib/index.d.ts`]: 'export declare function store(): Promise<void>;\n',
});

const APP_MARKER = `${APP}/node_modules/own-marker/index.js`;
const ROOT_MARKER = 'node_modules/marker/index.js';
const MARKER_SOURCE = 'export const marker = 1;\n';

const ROOT_WITH_MEMBER = Object.freeze({
  'package.json': ROOT_PACKAGE,
  [lateName(1)]: LATE_SOURCE,
  [`${APP}/package.json`]: MEMBER_PACKAGE,
});

const packageIn = (folder: string): Record<string, string> => ({
  [`${folder}/package.json`]: ROOT_PACKAGE,
  [`${folder}/tsconfig.json`]: FIXTURE_TSCONFIG,
  [`${folder}/${lateName(1)}`]: LATE_SOURCE,
});

interface Workspace {
  readonly files: Readonly<Record<string, string>>;
  readonly ignored?: string;
  readonly forced?: readonly string[];
  readonly untracked?: Readonly<Record<string, string>>;
  readonly from?: string;
  readonly scope?: readonly string[];
  readonly act?: (request: PolishRequest) => Promise<void>;
  readonly hooks?: CheckAgentHooks;
  readonly ports?: Ports;
}

async function driveIn(workspace: Workspace) {
  const root = await makeProject({
    '.gitignore': workspace.ignored ?? IGNORED_OUTPUT,
    ...workspace.files,
  });
  commitAll(root);
  if (workspace.forced !== undefined) {
    git(root, 'add', '-f', '--', ...workspace.forced);
    git(root, 'commit', '-q', '-m', 'forced');
  }
  await writeTree(root, workspace.untracked ?? {});
  const base = head(root);
  const { harness, requests } = scriptedHarness(workspace.act ?? fixBatch);
  const outcome = await runAgent(
    join(root, workspace.from ?? ''),
    [...AGENT_ARGS, ...(workspace.scope ?? [])],
    await agentHooks(harness, workspace.hooks),
    workspace.ports,
  );
  return { root, base, requests, outcome };
}

type Driven = Awaited<ReturnType<typeof driveIn>>;

const stoppedLines = (driven: Driven): readonly string[] =>
  driven.outcome.lines.filter((line) => line.includes(' stopped: '));

function expectUntouched(driven: Driven): void {
  expect([driven.requests, head(driven.root), status(driven.root)]).toStrictEqual([
    [],
    driven.base,
    '',
  ]);
  expectNoCheckout(driven.root);
}

function failingLink(shouldFail: (target: string, call: number) => boolean) {
  const targets: string[] = [];
  const link = async (target: string, path: string): Promise<void> => {
    targets.push(target);
    if (shouldFail(target, targets.length)) {
      return Promise.reject(new PortError({ message: `cannot link ${target}` }));
    }
    return nodeFs.link?.(target, path);
  };
  const ports: Ports = { ...quickPorts, fs: { ...quickPorts.fs, link } };
  return { targets, ports };
}

const failingGit = (command: string): Ports => {
  const refused: ExecResult = { code: 128, stdout: '', stderr: 'fatal: boom\n' };
  return interceptingPorts(async (call) =>
    Promise.resolve(call.command === 'git' && call.args[0] === command ? refused : undefined),
  );
};

function countingOrphans(seen: (readonly [boolean, number])[]): typeof check {
  return (project, options, ports, plugin) =>
    op('counting-orphans')(async (ctx): Promise<CheckResult> => {
      const result = await ctx.use(check(project, options, ports, plugin));
      const orphans = result.findings.filter((finding) => finding.rule === ORPHAN_RULE);
      seen.push([project.cwd.includes('.be-agent-'), orphans.length]);
      return result;
    });
}

describe('check --fix: the agent step in a workspace', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
  it('[AGW-01] a run from a package folder checks and commits that folder', async () => {
    const worked: string[] = [];
    const checked: string[] = [];
    const driven = await driveIn({
      files: packageIn(APP),
      from: APP,
      act: async (request) => {
        worked.push(realpathSync(request.repo));
        await fixBatch(request);
      },
      hooks: { check: checkAfter((cwd) => void checked.push(cwd)) },
    });
    const { root, requests, outcome } = driven;

    expect([outcome.exitCode, subjects(root), status(root)]).toStrictEqual([
      0,
      ['base', batchSubject(1, 1, 0)],
      '',
    ]);
    const places = worked.map((repo) => relative(realpathSync(dirname(root)), repo).split(sep));
    expect(
      places.map(([checkout, ...below]) => [isCheckout(String(checkout)), ...below]),
    ).toStrictEqual([[true, 'packages', 'app']]);
    const previews = checked.filter((cwd) => cwd.includes('.be-agent-'));
    expect(previews).toHaveLength(1);
    expect(previews[0]).toMatch(/\.be-agent-[^/\\]+-verify[/\\]packages[/\\]app$/);
    expect(requests.map((request) => request.repo)).not.toContain(previews[0]);
    expect(committedFiles(root)).toStrictEqual([`${APP}/${lateName(1)}`]);
    await expectBytes(root, { [`${APP}/${lateName(1)}`]: FIXED_SOURCE });
    expectNoCheckout(root, requests);
  });

  it('[AGW-02] a change outside the package folder is rejected', async () => {
    const driven = await driveIn({
      files: { ...packageIn(APP), 'packages/other/src/x.ts': OTHER_SOURCE },
      from: APP,
      act: async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, { '../other/src/x.ts': 'export const other = 2;\n' });
      },
    });

    expect([driven.outcome.exitCode, stoppedLines(driven)]).toStrictEqual([
      1,
      ['check --fix: batch 1 stopped: outside the scope: ../other/src/x.ts'],
    ]);
    expect([head(driven.root), status(driven.root)]).toStrictEqual([driven.base, '']);
    expectNoCheckout(driven.root, driven.requests);
  });

  it('[AGW-03] a change outside the file arguments is rejected', async () => {
    const driven = await driveIn({
      files: { ...packageIn(APP), [`${APP}/${lateName(2)}`]: LATE_SOURCE },
      from: APP,
      scope: [lateName(1)],
      act: async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, { [lateName(2)]: FIXED_SOURCE });
      },
    });

    expect([driven.outcome.exitCode, stoppedLines(driven)]).toStrictEqual([
      1,
      [`check --fix: batch 1 stopped: outside the scope: ${lateName(2)}`],
    ]);
    expect([head(driven.root), status(driven.root)]).toStrictEqual([driven.base, '']);
    expectNoCheckout(driven.root, driven.requests);
  });

  it('[AGW-04] a package under `test/` is no test for the fence', async () => {
    const folder = 'test/app';
    const file = `${folder}/${lateName(1)}`;
    const driven = await driveIn({
      files: { ...packageIn(folder), [file]: `${LATE_SOURCE}export const assert = 1;\n` },
      from: folder,
    });

    expect([driven.outcome.exitCode, stoppedLines(driven)]).toStrictEqual([0, []]);
    expect(committedFiles(driven.root)).toStrictEqual([file]);
  });

  it('[AGW-05] a typed finding of a package dependency counts the same', async () => {
    const seen: (readonly [boolean, number])[] = [];
    const driven = await driveIn({
      files: {
        'package.json': ROOT_PACKAGE,
        [`${APP}/package.json`]: MEMBER_PACKAGE,
        [`${APP}/tsconfig.json`]: FIXTURE_TSCONFIG,
        [`${APP}/src/a.ts`]: TYPED_SOURCE,
      },
      untracked: OWN_LIBRARY,
      act: idle,
      hooks: { check: countingOrphans(seen) },
    });

    expect([driven.outcome.exitCode, seen]).toStrictEqual([
      1,
      [
        [false, 1],
        [false, 1],
        [true, 1],
      ],
    ]);
    expect([head(driven.root), status(driven.root)]).toStrictEqual([driven.base, '']);
  });

  it('[AGW-06] both `node_modules` are seen and neither is committed', async () => {
    const linked: (readonly [boolean, boolean])[] = [];
    const driven = await driveIn({
      files: packageIn(APP),
      untracked: { [ROOT_MARKER]: MARKER_SOURCE, [APP_MARKER]: MARKER_SOURCE },
      from: APP,
      act: async (request) => {
        linked.push([
          existsSync(join(request.repo, '..', '..', ROOT_MARKER)),
          existsSync(join(request.repo, 'node_modules', 'own-marker', 'index.js')),
        ]);
        await fixBatch(request);
        git(request.repo, 'add', '-A');
        git(request.repo, 'commit', '-q', '-m', 'harness commit');
      },
    });
    const { root, requests, outcome } = driven;

    expect([outcome.exitCode, linked, status(root)]).toStrictEqual([0, [[true, true]], '']);
    expect(committedFiles(root)).toStrictEqual([`${APP}/${lateName(1)}`]);
    await expectBytes(root, { [ROOT_MARKER]: MARKER_SOURCE, [APP_MARKER]: MARKER_SOURCE });
    expectNoCheckout(root, requests);
  });

  it('[AGW-07] a folder that cannot be linked stops the run before step 1', async () => {
    const { ports } = failingLink((target) => target.endsWith(APP_DEPENDENCIES));
    const driven = await driveIn({
      files: { ...ROOT_WITH_MEMBER, 'src/nap.ts': NAP_SOURCE },
      untracked: { [APP_MARKER]: MARKER_SOURCE },
      ports,
    });

    expect([driven.outcome.exitCode, driven.outcome.lines.length]).toStrictEqual([2, 1]);
    expect(driven.outcome.lines[0]).toContain(`${APP}/node_modules`);
    expect(await readFileText(driven.root, 'src/nap.ts')).toBe(NAP_SOURCE);
    expectUntouched(driven);
  });

  it('[AGW-08] a link that fails in a later checkout stops that batch', async () => {
    const { targets, ports } = failingLink((_target, call) => call > 1);
    const driven = await driveIn({
      files: ROOT_WITH_MEMBER,
      untracked: { [APP_MARKER]: MARKER_SOURCE },
      ports,
    });

    expect([driven.outcome.exitCode, targets.length, stoppedLines(driven).length]).toStrictEqual([
      1, 2, 1,
    ]);
    expect(stoppedLines(driven)[0]).toMatch(
      /^check --fix: batch 1 stopped: .*packages\/app\/node_modules/,
    );
    expectUntouched(driven);
  });

  it('[AGW-09] [regression] a committed `node_modules` is not linked', async () => {
    const { targets, ports } = failingLink(() => false);
    const inner = 'fixtures/x/node_modules/dep/package.json';
    const driven = await driveIn({
      files: {
        ...ROOT_WITH_MEMBER,
        'fixtures/x/package.json': MEMBER_PACKAGE,
        [inner]: MEMBER_PACKAGE,
      },
      forced: [inner],
      untracked: { 'fixtures/x/node_modules/dep/node_modules/y/index.js': MARKER_SOURCE },
      ports,
    });

    expect([driven.outcome.exitCode, targets]).toStrictEqual([0, []]);
    expectNoCheckout(driven.root, driven.requests);
  });

  it('[AGW-10] packages that cannot be listed are refused with the cause', async () => {
    const driven = await driveIn({ files: ROOT_WITH_MEMBER, ports: failingGit('ls-files') });

    expect([driven.outcome.exitCode, driven.outcome.lines.length]).toStrictEqual([2, 1]);
    expect(driven.outcome.lines[0]).toMatch(
      /the packages of the repository cannot be listed: fatal: boom(?:;|$)/,
    );
    expectUntouched(driven);
  });

  it('[AGW-11] an untracked `be-check.jsonl` in a package folder gets its own line', async () => {
    const folder = 'packages/my app';
    const driven = await driveIn({
      files: packageIn(folder),
      ignored: 'node_modules/\n',
      untracked: { [`${folder}/be-check.jsonl`]: '' },
      from: folder,
    });

    expect([driven.outcome.exitCode, driven.outcome.lines]).toStrictEqual([2, [OUTPUT_FILE_LINE]]);
    expect([driven.requests, head(driven.root)]).toStrictEqual([[], driven.base]);
  });

  it('[AGW-12] a dependency folder that cannot be read is named', async () => {
    const exists = async (path: string): Promise<boolean> =>
      path.endsWith(APP_DEPENDENCIES)
        ? Promise.reject(new PortError({ message: `cannot read ${path}` }))
        : nodeFs.exists(path);
    const driven = await driveIn({
      files: ROOT_WITH_MEMBER,
      untracked: { [APP_MARKER]: MARKER_SOURCE },
      ports: { ...quickPorts, fs: { ...quickPorts.fs, exists } },
    });

    expect([driven.outcome.exitCode, driven.outcome.lines.length]).toStrictEqual([2, 1]);
    expect(driven.outcome.lines[0]).toContain(`${APP}/node_modules`);
    expectUntouched(driven);
  });

  it('[AGW-13] [regression] a large committed `node_modules` does not stop the run', async () => {
    const { targets, ports } = failingLink(() => false);
    const deep = ['a', 'b', 'c'].map((letter) => letter.repeat(200)).join('/');
    const paths = Array.from(
      { length: 1800 },
      (_, index) => `fixtures/x/node_modules/${deep}/${String(index).padStart(4, '0')}.js`,
    );
    expect(paths.join('').length).toBeGreaterThan(MEBIBYTE);
    const driven = await driveIn({
      files: {
        ...ROOT_WITH_MEMBER,
        'fixtures/x/package.json': MEMBER_PACKAGE,
        ...Object.fromEntries(paths.map((path) => [path, ''])),
      },
      forced: ['fixtures/x/node_modules'],
      ports,
    });

    expect([driven.outcome.exitCode, targets]).toStrictEqual([0, []]);
    expectNoCheckout(driven.root, driven.requests);
  });

  it('[AGW-14] committed folders that cannot be listed are refused with the cause', async () => {
    const driven = await driveIn({ files: ROOT_WITH_MEMBER, ports: failingGit('ls-tree') });

    expect([driven.outcome.exitCode, driven.outcome.lines.length]).toStrictEqual([2, 1]);
    expect(driven.outcome.lines[0]).toMatch(
      /the packages of the repository cannot be listed: fatal: boom(?:;|$)/,
    );
    expectUntouched(driven);
  });

  it('[AGW-15] the check of a batch sees the ignored build output of a sibling package', async () => {
    const source =
      "import { built } from '../../lib/dist/index.js';\nexport const used: string = built;\n";
    const driven = await driveIn({
      files: {
        'package.json': ROOT_PACKAGE,
        [`${APP}/package.json`]: MEMBER_PACKAGE,
        [`${APP}/tsconfig.json`]: FIXTURE_TSCONFIG,
        [`${APP}/src/used.ts`]: source,
      },
      ignored: `${IGNORED_OUTPUT}dist/\n`,
      untracked: { 'packages/lib/dist/index.d.ts': 'export declare const built: number;\n' },
      from: APP,
      ports: compilingPorts,
      act: async (request) =>
        writeTree(request.repo, { 'src/used.ts': source.replace('used: string', 'used: number') }),
    });

    expect([driven.outcome.exitCode, stoppedLines(driven)]).toStrictEqual([0, []]);
    expect(subjects(driven.root)).toStrictEqual(['base', batchSubject(1, 1, 0)]);
    expect([committedFiles(driven.root), status(driven.root)]).toStrictEqual([
      [`${APP}/src/used.ts`],
      '',
    ]);
    expectNoCheckout(driven.root, driven.requests);
  });

  it('[AGW-16] a report that the agent writes in a package folder is not committed', async () => {
    const report = `${APP}/be-check.jsonl`;
    const driven = await driveIn({
      files: { ...packageIn(APP), [report]: '' },
      ignored: 'node_modules/\n',
      from: APP,
      act: async (request) => {
        await fixBatch(request);
        await writeTree(request.repo, { 'be-check.jsonl': 'from the agent\n' });
      },
    });

    expect(stoppedLines(driven)).toStrictEqual([]);
    expect(committedFiles(driven.root)).toStrictEqual([`${APP}/${lateName(1)}`]);
    expectNoCheckout(driven.root, driven.requests);
  });
});

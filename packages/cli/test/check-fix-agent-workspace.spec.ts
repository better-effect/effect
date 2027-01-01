import { realpathSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';
import { op } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import { nodeExec } from '../src/node-host.ts';
import type { Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  FIXED_SOURCE,
  IGNORED_OUTPUT,
  LATE_SOURCE,
  OTHER_SOURCE,
  batchSubject,
  checkAfter,
  committedFiles,
  expectBytes,
  expectNoCheckout,
  fixBatch,
  head,
  idle,
  isCheckout,
  lateName,
  quickPorts,
  status,
  subjects,
} from './support/fix-agent-fixtures.ts';
import { FIXTURE_TSCONFIG, cleanupProjects, writeTree } from './support/project.ts';
import {
  APP,
  MEMBER_PACKAGE,
  ROOT_PACKAGE,
  packageIn,
  driveIn,
  stoppedLines,
} from './support/fix-agent-workspace-fixtures.ts';

afterAll(cleanupProjects);

const ORPHAN_RULE = '@better-effect/no-orphan-promise';

const compilingPorts: Ports = {
  ...quickPorts,
  exec: {
    run: async (command, args, cwd, options) =>
      args[0]?.endsWith('run-jscpd.js') === true
        ? { code: 127, stdout: '', stderr: '' }
        : nodeExec.run(command, args, cwd, options),
  },
};

const OUTPUT_FILE_LINE =
  'check --fix: be-check.jsonl is untracked; add it to .gitignore or remove it, because step 2 rolls back with git and needs a clean tree; nothing was written';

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

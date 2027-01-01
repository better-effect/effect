import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { NamedError } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeFs } from '../src/node-host.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import {
  AGENT_TEST_TIMEOUT_MS,
  APP,
  MEMBER_PACKAGE,
  ROOT_PACKAGE,
  driveIn,
  expectUntouched,
  failingGit,
  failingLink,
  packageIn,
  stoppedLines,
} from './support/fix-agent-workspace-fixtures.ts';
import {
  committedFiles,
  expectBytes,
  expectNoCheckout,
  fixBatch,
  git,
  interceptingPorts,
  LATE_SOURCE,
  lateName,
  quickPorts,
  status,
} from './support/fix-agent-fixtures.ts';
import { cleanupProjects, readFileText } from './support/project.ts';

afterAll(cleanupProjects);

class PortError extends NamedError('PortError')<{ readonly message: string }> {}

const APP_DEPENDENCIES = join('packages', 'app', 'node_modules');
const APP_MARKER = `${APP}/node_modules/own-marker/index.js`;
const ROOT_MARKER = 'node_modules/marker/index.js';
const MARKER_SOURCE = 'export const marker = 1;\n';
const MEBIBYTE = 1_048_576;
const NAP_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const ROOT_WITH_MEMBER = Object.freeze({
  'package.json': ROOT_PACKAGE,
  [lateName(1)]: LATE_SOURCE,
  [`${APP}/package.json`]: MEMBER_PACKAGE,
});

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

describe('check --fix: the agent step in a workspace', { timeout: AGENT_TEST_TIMEOUT_MS }, () => {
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
});

import { causeOf, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import { linkDependencies, repositoryOf } from '../src/check/fix-agent-repository.ts';
import { selectedScope } from '../src/check/fix-selected-scope.ts';
import { scanFixSites } from '../src/check/fix.ts';
import { writeOutputFile } from '../src/check/output.ts';
import { nodeFs } from '../src/node-host.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';

const CWD = '/work/app';
const STOP = new Error('stop now');

const PROJECT: ProjectInfo = {
  cwd: CWD,
  tsconfig: 'tsconfig.json',
  packageJSON: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const FIXABLE_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const quietExec = {
  run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};

type Abort = () => Promise<never>;

async function endingOf(build: (abort: Abort) => Op<unknown>): Promise<readonly unknown[]> {
  const controller = cancellation();
  const abort: Abort = async () => {
    controller.abort(STOP);
    return Promise.reject(STOP);
  };
  const ended = await run(build(abort), {}, { signal: controller.signal });
  return ended.kind === 'ok' ? [ended.kind, ended.value] : [ended.kind, causeOf(ended)];
}

function portsWith(fs: Partial<Ports['fs']>): Ports {
  const { ports } = fakeWorld();
  return { ...ports, fs: { ...ports.fs, ...fs } };
}

afterAll(cleanupProjects);

describe('check --fix passes an abort on', () => {
  it(
    '[FXA-01] an abort while a fix is written ends the command as aborted',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'fixture',
          dependencies: { '@better-effect/core': '1.0.0' },
        }),
        'src/a.ts': FIXABLE_SOURCE,
      });
      const project = await projectInfo(dir);

      const ended = await endingOf((abort) => {
        const ports = { ...realPorts, exec: quietExec, fs: { ...nodeFs, createText: abort } };
        return runCheckCommand(['--fix', '--yes'], project, ports, { env: { PATH: '' } });
      });

      expect(ended).toStrictEqual(['aborted', STOP]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[FXA-02] an abort inside a fix generator ends the scan as aborted', async () => {
    const ended = await endingOf((abort) =>
      scanFixSites(CWD, fakeWorld().ports, [{ id: 'demo', generate: abort }], []),
    );

    expect(ended).toStrictEqual(['aborted', STOP]);
  });

  it('[FXA-03] an abort while a file argument is probed is no refusal', async () => {
    const realpath = async (path: string): Promise<string> => Promise.resolve(path);
    const ended = await endingOf((abort) =>
      selectedScope(PROJECT, portsWith({ realpath, exists: abort }), ['src/a.ts']),
    );

    expect(ended).toStrictEqual(['aborted', STOP]);
  });

  it('[FXA-04] an abort while a dependency folder is probed is no refusal', async () => {
    const ended = await endingOf((abort) => repositoryOf(PROJECT, portsWith({ exists: abort })));

    expect(ended).toStrictEqual(['aborted', STOP]);
  });

  it('[FXA-05] an abort while a dependency folder is linked is no refusal', async () => {
    const repository = { root: CWD, prefix: '', dependencies: ['node_modules'] };
    const ended = await endingOf((abort) => linkDependencies(repository, abort, '/work/copy'));

    expect(ended).toStrictEqual(['aborted', STOP]);
  });

  it('[FXA-06] an abort while the report file is written is no warning', async () => {
    const ended = await endingOf((abort) =>
      writeOutputFile(portsWith({ createText: abort }), CWD, 'text'),
    );

    expect(ended).toStrictEqual(['aborted', STOP]);
  });
});

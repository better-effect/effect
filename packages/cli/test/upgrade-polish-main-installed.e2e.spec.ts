import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';
import {
  PATH_FOLDER,
  fixture,
  rig,
  unknownOption,
} from './support/upgrade-polish-main-fixtures.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

describe('upgrade --polish on the real pipeline', () => {
  it(
    '[PO-05] an installed named harness is still refused as an unknown option and never starts',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], { env: { PATH: PATH_FOLDER } });
      expect(
        await promiseOfOp(
          main(['upgrade', '--polish=codex', '--no-install', '--no-bench'], run.io),
        ),
      ).toBe(ExitCode.USAGE);
      expect(run.events).toStrictEqual([{ kind: 'err', text: unknownOption('--polish=codex') }]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-05] a harness whose version probe would exit 126 is refused as an unknown option and never probed',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], {
        env: { PATH: PATH_FOLDER },
        answer: () => ({ code: 126, stdout: '', stderr: 'not executable' }),
      });
      expect(
        await promiseOfOp(
          main(['upgrade', '--polish=codex', '--no-install', '--no-bench'], run.io),
        ),
      ).toBe(ExitCode.USAGE);
      expect(run.events).toStrictEqual([{ kind: 'err', text: unknownOption('--polish=codex') }]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

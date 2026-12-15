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
    '[PO-05] a named harness that is absent from PATH is refused as an unknown option and nothing runs',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [], { env: { PATH: PATH_FOLDER } });
      expect(
        await promiseOfOp(
          main(['upgrade', '--polish=gemini', '--no-install', '--no-bench'], run.io),
        ),
      ).toBe(ExitCode.USAGE);
      expect(run.events).toStrictEqual([{ kind: 'err', text: unknownOption('--polish=gemini') }]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-07] --polish with no PATH is refused as an unknown option and nothing runs',
    async () => {
      const dir = await fixture();
      const run = rig(dir, []);
      expect(
        await promiseOfOp(main(['upgrade', '--polish', '--no-install', '--no-bench'], run.io)),
      ).toBe(ExitCode.USAGE);
      expect(run.events).toStrictEqual([{ kind: 'err', text: unknownOption('--polish') }]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

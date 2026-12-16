import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, realPorts } from './support/project.ts';
import {
  PATH_FOLDER,
  fixture,
  polishMissing,
  rig,
  unknownOption,
} from './support/upgrade-polish-main-fixtures.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

describe('upgrade --polish on the real pipeline', () => {
  it(
    '[PO-05][regression] without the flag no harness starts, no notice is printed and there is no polish stage',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], { env: { PATH: PATH_FOLDER } });
      expect(await promiseOfOp(main(['upgrade', '--no-bench'], run.io))).toBe(ExitCode.FINDINGS);
      expect(run.events).toStrictEqual([]);
      expect((await polishMissing(dir)).stages).not.toContain('polish');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-06] a harness name after --polish= exits 2 as an unknown option before anything else runs',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [], { env: { PATH: PATH_FOLDER } });
      expect(await promiseOfOp(main(['upgrade', '--polish=claude'], run.io))).toBe(ExitCode.USAGE);
      expect(run.events).toStrictEqual([{ kind: 'err', text: unknownOption('--polish=claude') }]);
      expect(await realPorts.fs.exists(`${dir}/be-migration`)).toBe(false);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

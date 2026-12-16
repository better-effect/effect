import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, realPorts } from './support/project.ts';
import {
  BROKEN,
  fastPorts,
  fixture,
  recordOf,
  stringsOf,
} from './support/upgrade-polish-main-fixtures.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

describe('upgrade --polish on the real pipeline', () => {
  it(
    '[PO-08][regression] a polish stage that rejects with another error exits 7 and keeps its message',
    async () => {
      const dir = await fixture();
      const options: UpgradeOptions = {
        cwd: dir,
        install: false,
        bench: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        polish: { harness: launcherFor('codex', realPorts) },
        stages: { polish: async () => await Promise.reject(new TypeError(BROKEN)) },
      };
      expect(await promiseOfOp(upgrade(options, fastPorts))).toBe(ExitCode.INTERNAL);
      expect(stringsOf((await recordOf(dir))['notes'])).toContain(BROKEN);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';
import {
  OFF_AUTO,
  OFF_GEMINI,
  PATH_FOLDER,
  fixture,
  recordOf,
  rig,
  stringsOf,
} from './support/upgrade-polish-main-fixtures.ts';

afterAll(cleanupProjects);

describe('upgrade --polish on the real pipeline', () => {
  it(
    '[PO-05] an absent named harness starts nothing and reports why in the notes and on stderr',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [], { env: { PATH: PATH_FOLDER } });
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish=gemini'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      expect(run.events).toStrictEqual([{ kind: 'err', text: OFF_GEMINI }]);
      const record = await recordOf(dir);
      expect(stringsOf(record['stages'])).not.toContain('polish');
      expect(stringsOf(record['notes'])).toContain(OFF_GEMINI);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-07] an environment with no PATH finds no harness and records the report line',
    async () => {
      const dir = await fixture();
      const run = rig(dir, []);
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      expect(run.events).toStrictEqual([{ kind: 'err', text: OFF_AUTO }]);
      expect(stringsOf((await recordOf(dir))['notes'])).toContain(OFF_AUTO);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

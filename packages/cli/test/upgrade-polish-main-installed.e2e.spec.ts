import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects } from './support/project.ts';
import {
  NOTICE_CODEX,
  PATH_FOLDER,
  fixture,
  isRecord,
  recordOf,
  rig,
  stringsOf,
} from './support/upgrade-polish-main-fixtures.ts';

afterAll(cleanupProjects);

describe('upgrade --polish on the real pipeline', () => {
  it(
    '[PO-05] an installed named harness prints the notice, probes its version and fixes, in that order',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], { env: { PATH: PATH_FOLDER } });
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish=codex'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      const [notice, version, fix] = run.events;
      expect(notice).toStrictEqual({ kind: 'err', text: NOTICE_CODEX });
      expect(version).toStrictEqual({ kind: 'call', text: 'codex --version' });
      expect(fix?.kind === 'call' && fix.text.startsWith('codex exec --full-auto ')).toBe(true);
      const record = await recordOf(dir);
      expect(stringsOf(record['stages'])).toContain('polish');
      expect(isRecord(record['polish']) ? record['polish']['harnessVersion'] : undefined).toBe(
        '1.0.0',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PO-05] a version probe that exits 126 is the only harness call and becomes a note',
    async () => {
      const dir = await fixture();
      const run = rig(dir, [`${PATH_FOLDER}/codex`], {
        env: { PATH: PATH_FOLDER },
        answer: () => ({ code: 126, stdout: '', stderr: 'not executable' }),
      });
      expect(await main(['upgrade', '--no-install', '--no-bench', '--polish=codex'], run.io)).toBe(
        ExitCode.FINDINGS,
      );
      expect(run.events.filter((event) => event.kind === 'call')).toStrictEqual([
        { kind: 'call', text: 'codex --version' },
      ]);
      const record = await recordOf(dir);
      expect(stringsOf(record['stages'])).toContain('polish');
      expect(record['polish']).toBeUndefined();
      expect(stringsOf(record['notes'])).toContain(
        'Polish could not start codex: codex exited with code 126: not executable',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

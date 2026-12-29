import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { argv, stderr } from 'node:process';
import { NamedError, op, panic, runMain } from '@better-effect/kernel';
import type { Answer } from './catalogue-tables-render.ts';

class SyncMainExit extends NamedError('SyncMainExit')<{ readonly code: number }> {}

function runSyncMain(moduleURL: string, sync: () => Answer<void>): void {
  if (argv[1] === undefined || moduleURL !== pathToFileURL(path.resolve(argv[1])).href) return;
  runMain(
    op<{ errors: SyncMainExit }>('sync-main')(async (context) => {
      const outcome = await Promise.resolve(sync());
      if (outcome.kind === 'defect') return panic(outcome.defect);
      if (outcome.kind === 'failure') {
        stderr.write(`${outcome.error.message}\n`);
        return context.fail(new SyncMainExit({ code: 1 }));
      }
      return 0;
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}

export { runSyncMain };

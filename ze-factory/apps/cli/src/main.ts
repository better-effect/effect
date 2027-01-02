import process, { argv, env } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { listenCrashes } from '@better-effect/zf-host-node';
import { HANDOVER_VARIABLE } from '@better-effect/zf-model';
import { bootstrapOf } from './bootstrap.ts';
import { ContributeExit } from './exit-report.ts';
import { isEntry } from './process-targets.ts';
import { parseCommand } from './contribute-command.ts';
import { isDirect } from './flags.ts';
import { USAGE } from './cli-usage.ts';
import { exitCodeOf, failLine } from '@better-effect/zf-model';
import { mainRuntime } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';
import { supervisorCommand } from './supervisor-main.ts';

function isLabelSync(mode: string): mode is 'labels' | 'sync-labels' {
  return mode === 'labels' || mode === 'sync-labels';
}

function isMigration(
  mode: string,
): mode is 'migrate-labels' | 'apply-label-migration' | 'undo-label-migration' {
  return (
    mode === 'migrate-labels' || mode === 'apply-label-migration' || mode === 'undo-label-migration'
  );
}

function command(runtime: MainRuntime): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('contribute-command')(async (ctx) => {
    if (env[HANDOVER_VARIABLE] !== undefined) return ctx.use(supervisorCommand(runtime, true));
    const parsed = parseCommand(argv.slice(2));
    if (parsed.kind !== 'ok') {
      runtime.terminal.out(USAGE);
      return ctx.fail(
        new ContributeExit({
          code: exitCodeOf(parsed.error),
          line: failLine(parsed.error.message, ''),
        }),
      );
    }
    const { flags, mode } = parsed.value;
    if (isLabelSync(mode)) {
      const { syncLabels } = await import('./label-sync.ts');
      return ctx.use(syncLabels(flags, runtime, mode === 'sync-labels'));
    }
    if (isMigration(mode)) {
      const { migrateLabels } = await import('./label-migration.ts');
      return ctx.use(migrateLabels(flags, runtime, mode, parsed.value.resolutions));
    }
    const request = { ...parsed.value, mode };
    if (mode !== 'start') {
      const { machineSetup } = await import('./machine-setup.ts');
      return ctx.use(machineSetup(request, runtime));
    }
    if (flags.help) {
      runtime.terminal.out(USAGE);
      return 0;
    }
    if (isDirect(flags)) {
      listenCrashes(process, runtime.noteEvent);
      const { directorStart } = await import('./director-start.ts');
      return ctx.use(directorStart(flags, runtime));
    }
    if (process.stdin.isTTY && process.stdout.isTTY) {
      const { machineSetup } = await import('./machine-setup.ts');
      await ctx.use(machineSetup(request, runtime));
    }
    return ctx.use(bootstrapOf(runtime));
  });
}
if (isEntry(import.meta.url)) {
  const runtime = mainRuntime();
  runMain(command(runtime), runtime.mainOptions());
}

import process, { argv, env } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { listenCrashes } from '@better-effect/zf-host-node';
import { HANDOVER_VARIABLE } from '@better-effect/zf-model';
import { handoverOf } from './supervisor-renew.ts';
import { ContributeExit } from './exit-report.ts';
import { isEntry } from './process-targets.ts';
import { isDirect, parseFlags } from './flags.ts';
import { USAGE } from './cli-usage.ts';
import { exitCodeOf, failLine } from '@better-effect/zf-model';
import { mainRuntime } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';
import { supervisorOf } from './supervisor-start.ts';

function command(runtime: MainRuntime): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('contribute-command')(async (ctx) => {
    const parsed = parseFlags(argv.slice(2));
    if (parsed.kind !== 'ok') {
      runtime.terminal.out(USAGE);
      return ctx.fail(
        new ContributeExit({
          code: exitCodeOf(parsed.error),
          line: failLine(parsed.error.message, ''),
        }),
      );
    }
    if (parsed.value.help) {
      runtime.terminal.out(USAGE);
      return 0;
    }
    if (isDirect(parsed.value)) {
      listenCrashes(process, runtime.noteEvent);
      const { directorStart } = await import('./director-start.ts');
      return ctx.use(directorStart(parsed.value, runtime));
    }
    const handover = handoverOf(env);
    Reflect.deleteProperty(env, HANDOVER_VARIABLE);
    return ctx.use(supervisorOf(runtime, parsed.value, handover, handover !== undefined));
  });
}
if (isEntry(import.meta.url)) {
  const runtime = mainRuntime();
  runMain(command(runtime), runtime.mainOptions());
}

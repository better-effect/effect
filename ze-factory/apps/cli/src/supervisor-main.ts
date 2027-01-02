import { argv, env } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXIT, HANDOVER_VARIABLE } from '@better-effect/zf-model';
import { ContributeExit } from './exit-report.ts';
import { isDirect, parseFlags } from './flags.ts';
import { readLaunch, readLegacy } from './handover.ts';
import { mainRuntime } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';
import { isEntry } from './process-targets.ts';
import { supervisorOf } from './supervisor-start.ts';

export function supervisorCommand(
  runtime: MainRuntime,
  legacy = false,
): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('supervisor-command')(async (ctx) => {
    const text = env[HANDOVER_VARIABLE] ?? '';
    Reflect.deleteProperty(env, HANDOVER_VARIABLE);
    const launch = legacy ? undefined : readLaunch(text);
    const from = legacy ? readLegacy(text) : launch?.from;
    const parsed = parseFlags(argv.slice(2), { restart: from !== undefined });
    if (parsed.kind !== 'ok' || isDirect(parsed.value)) {
      return ctx.fail(
        new ContributeExit({
          code: EXIT.usage,
          line: 'contribute: supervisor requires a start command',
        }),
      );
    }
    if (launch === undefined && from === undefined) {
      return ctx.fail(
        new ContributeExit({
          code: EXIT.fault,
          line: 'contribute: invalid supervisor handover. Restart pnpm contribute.',
        }),
      );
    }
    return ctx.use(supervisorOf(runtime, parsed.value, from, { attempt: launch?.attempt }));
  });
}

if (isEntry(import.meta.url)) {
  const runtime = mainRuntime();
  runMain(supervisorCommand(runtime), runtime.mainOptions());
}

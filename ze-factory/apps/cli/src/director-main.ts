import process, { argv, env } from 'node:process';
import { causeOf, op, panic, runMain, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ignoreHangups, listenCrashes } from '@better-effect/zf-host-node';
import { EXIT } from '@better-effect/zf-model';
import { restartOf } from './restart-kit.ts';
import { newHealState } from './supervisor-heal.ts';
import { orphanWatch } from './supervisor-renew.ts';
import { ContributeExit } from './exit-report.ts';
import { isEntry } from './process-targets.ts';
import { isDirect, parseFlags } from './flags.ts';
import { mainRuntime } from './main-runtime.ts';
import type { MainRuntime } from './main-runtime.ts';
import { supervisorOf } from './supervisor-start.ts';
import { directorStart } from './director-start.ts';

function director(runtime: MainRuntime): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('contribute-child')(async (ctx) => {
    const parsed = parseFlags(argv.slice(2), { restart: restartOf(env) > 0 });
    if (parsed.kind !== 'ok' || isDirect(parsed.value))
      return ctx.fail(
        new ContributeExit({
          code: EXIT.usage,
          line: 'contribute: director requires a start command',
        }),
      );
    const { noteEvent } = runtime;
    noteEvent('director-loaded', { pid: process.pid });
    const orphan = orphanWatch(() => process.ppid);
    const done = await ctx.use(settle(directorStart(parsed.value, runtime, orphan)));
    const last = orphan.end();
    if (last !== undefined) {
      const restart = restartOf(env) + 1;
      noteEvent('runner-becomes-supervisor', { restart, code: last.code });
      return ctx.use(
        supervisorOf(runtime, parsed.value, { restart, last, heal: newHealState() }, undefined),
      );
    }
    if (done.kind === 'ok') return done.value;
    return done.kind === 'failure' ? ctx.fail(done.error) : panic(causeOf(done));
  });
}

if (isEntry(import.meta.url)) {
  const runtime = mainRuntime();
  listenCrashes(process, runtime.noteEvent);
  ignoreHangups(process);
  runMain(director(runtime), runtime.mainOptions(true));
}

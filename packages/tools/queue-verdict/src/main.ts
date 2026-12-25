import process from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { outcomeMessage } from '@better-effect/kernel/guards';
import { defaultSources, EXIT_PASS, EXIT_UNREADABLE, main } from './queue-verdict.ts';

class QueueVerdictExit extends NamedError('QueueVerdictExit')<{ readonly code: number }> {}

async function verdict(): Promise<number> {
  const sources = await defaultSources(process.cwd(), process.env);
  if (sources.kind === 'ok') return main(process.env, sources.value, console.log);
  console.error(`queue-verdict: ${outcomeMessage(sources)}`);
  return EXIT_UNREADABLE;
}

runMain(
  op<{ errors: QueueVerdictExit }>('queue-verdict-entry')(async (ctx) => {
    const code = await verdict();
    return code === EXIT_PASS ? code : ctx.fail(new QueueVerdictExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);

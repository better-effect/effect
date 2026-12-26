import process from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { takeOption } from '@better-effect/tools-io/options';
import { EXIT_ERROR, EXIT_PASS, main, USAGE } from './check-red-scope.ts';
import { redScopeSettingsOf } from './settings.ts';

class RedScopeExit extends NamedError('RedScopeExit')<{ readonly code: number }> {}

async function redScope(args: readonly string[]): Promise<number> {
  const { value: config, rest } = takeOption(args, '--config');
  if (config === undefined) {
    console.error(USAGE);
    return EXIT_ERROR;
  }
  const settings = redScopeSettingsOf(config);
  if (settings === undefined) {
    console.error(`check-red-scope: the config ${config} is missing or has a wrong field`);
    return EXIT_ERROR;
  }
  return main(rest, process.env, process.cwd(), settings);
}

runMain(
  op<{ errors: RedScopeExit }>('red-scope-entry')(async (ctx) => {
    const code = await redScope(process.argv.slice(2));
    return code === EXIT_PASS ? code : ctx.fail(new RedScopeExit({ code }));
  }),
  {
    exitCode: (failure) => failure.code,
    report: (result) => {
      if (result.kind === 'defect') console.error(result.defect);
    },
    signals: [],
  },
);

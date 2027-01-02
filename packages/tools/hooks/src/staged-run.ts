import path from 'node:path';
import process from 'node:process';
import { causeOf, NamedError, op, panic, runMain, settle } from '@better-effect/kernel';
import { EXIT_CLEAN, EXIT_SETUP } from '@better-effect/tools-changed-files/exit-codes';
import { takeOption } from '@better-effect/tools-io/options';
import { hookSettingsOf } from './settings.ts';
import { defaultTools, main, STAGED_USAGE } from './staged-checks.ts';

const CONFIG_OPTION = '--config';

class StagedExit extends NamedError('StagedExit')<{ readonly code: number }> {}

async function staged(root: string, args: readonly string[]): Promise<number> {
  const taken = takeOption(args, CONFIG_OPTION);
  const settings =
    taken.value === undefined ? undefined : hookSettingsOf(path.resolve(root, taken.value));
  if (settings === undefined) {
    console.error(`staged-checks: ${STAGED_USAGE}`);
    return EXIT_SETUP;
  }
  const tools = defaultTools(root, settings.binFolder, settings.oxlintConfig);
  return main(taken.rest, root, tools, process.env, settings);
}

runMain(
  op<{ errors: StagedExit }>('staged-checks-entry')(async (ctx) => {
    const check = op('staged-checks')(async () => staged(process.cwd(), process.argv.slice(2)));
    const ended = await ctx.use(settle(check));
    if (ended.kind !== 'ok') {
      const cause = causeOf(ended);
      console.error(cause);
      return panic(cause);
    }
    const code = ended.value;
    return code === EXIT_CLEAN ? code : ctx.fail(new StagedExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);

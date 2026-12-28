import path from 'node:path';
import process from 'node:process';
import { NamedError, op, runMain } from '@better-effect/kernel';
import { run } from '@better-effect/core';
import { readStandardInputOp } from './airlocks/hook-io.ts';
import { EXIT_CLEAN, EXIT_SETUP } from '@better-effect/tools-changed-files/exit-codes';
import { takeOption } from '@better-effect/tools-io/options';
import { hookSettingsOf } from './settings.ts';
import { defaultTools, main } from './push-checks.ts';

const CONFIG_OPTION = '--config';

class PushExit extends NamedError('PushExit')<{ readonly code: number }> {}

async function push(args: readonly string[]): Promise<number> {
  const taken = takeOption(args, CONFIG_OPTION);
  const settings =
    taken.value === undefined
      ? undefined
      : hookSettingsOf(path.resolve(process.cwd(), taken.value));
  if (settings === undefined) {
    console.error(`push-checks: usage: node push.ts ${CONFIG_OPTION} <file> <remote> <url>`);
    return EXIT_SETUP;
  }
  const input = await run(readStandardInputOp());
  const stdin = input.kind === 'ok' ? input.value : '';
  return main(taken.rest, process.cwd(), defaultTools(), process.env, stdin, settings);
}

runMain(
  op<{ errors: PushExit }>('push-checks-entry')(async (ctx) => {
    const code = await push(process.argv.slice(2));
    return code === EXIT_CLEAN ? code : ctx.fail(new PushExit({ code }));
  }),
  { exitCode: (failure) => failure.code, report: false, signals: [] },
);

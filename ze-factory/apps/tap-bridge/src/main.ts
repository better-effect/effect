import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { argv, env, stderr, stdout } from 'node:process';
import { op, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { homeOf } from '@better-effect/zf-model';
import { askLine } from './airlocks/console.ts';
import { COMMANDS } from './commands.ts';
import { HOME_PART } from './config.ts';
import { BridgeError } from './model/error.ts';
import { messageOf } from './model/types.ts';

const FAILED = 1;
const CODE_BYTES = 6;
const USAGE = 'use: pnpm chat-bridge   (or, for one part only: sign-in, channels)';

function entryOf(name: string): Op<void, BridgeError> {
  return op<{ errors: BridgeError }>('chat-bridge')(async (ctx) => {
    const command = COMMANDS[name];
    if (command === undefined) return ctx.fail(new BridgeError({ message: USAGE }));
    const outcome = await command({
      home: path.join(homeOf(env, homedir()), HOME_PART),
      env,
      print: (line) => stdout.write(`${line}\n`),
      log: (line) => stderr.write(`chat bridge: ${line}\n`),
      sleep: async (ms) => ctx.sleep(ms),
      running: () => !ctx.signal.aborted,
      ask: async (question, secret) => askLine(question, secret)({}),
      code: () => randomBytes(CODE_BYTES).toString('hex'),
    });
    return outcome.kind === 'ok'
      ? undefined
      : ctx.fail(new BridgeError({ message: messageOf(outcome) }));
  });
}

runMain(entryOf(argv[2] ?? 'run'), {
  exitCode: () => FAILED,
  report: (result) => {
    if (result.kind === 'failure') stderr.write(`chat bridge: ${result.error.message}\n`);
    if (result.kind === 'defect') stderr.write(`chat bridge: fault: ${String(result.defect)}\n`);
  },
});

#!/usr/bin/env node
import { NamedError, op, runMain } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { entryPath } from './airlocks/process.ts';
import { ExitCode } from './exit-codes.ts';
import type { Io } from './ports.ts';

export const COMMANDS: readonly string[] = Object.freeze(['upgrade', 'check']);

export const USAGE = `Usage: better-effect <command> [options]

Commands:
  upgrade   migrate Effect code to better-effect
              [--only <glob>] [--no-bench] [--report-dir <dir>]
  check     verify a migrated tree
              [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]

Options:
  --help    show this text
`;

export const main: (args: readonly string[], io: Io) => Op<ExitCode> = notImplemented;

class CommandFailed extends NamedError('CommandFailed')<{ readonly code: number }> {}

export const exitCodeOf: (pending: Promise<number>, report: (text: string) => void) => Op<number> =
  notImplemented;

const startCli: () => Op<number> = notImplemented;

if (entryPath() === import.meta.filename) {
  runMain(
    op<{ errors: CommandFailed }>('better-effect')(async (context) => {
      const code = await context.use(startCli());
      return code === ExitCode.OK ? undefined : context.fail(new CommandFailed({ code }));
    }),
    { exitCode: ({ code }) => code, report: false, signals: [] },
  );
}

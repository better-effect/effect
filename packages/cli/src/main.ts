#!/usr/bin/env node
import { argv } from 'node:process';
import { ExitCode } from './exit-codes.ts';
import { nodeIo } from './node-ports.ts';
import type { Io } from './ports.ts';

export const COMMANDS: readonly string[] = ['upgrade', 'check', 'bench', 'report'];

export const USAGE = `Usage: be <command> [options]

Commands:
  upgrade   migrate Effect code to better-effect
  check     verify a migrated tree
  bench     run the benchmark harness
  report    print the migration report

Options:
  --help    show this text
`;

export function main(args: readonly string[], io: Io): Promise<ExitCode> {
  const [command] = args;
  if (command === '--help' || command === '-h') {
    io.out(USAGE);
    return Promise.resolve(ExitCode.OK);
  }
  if (command === undefined || !COMMANDS.includes(command)) {
    io.err(command === undefined ? USAGE : `Unknown command: ${command}\n\n${USAGE}`);
    return Promise.resolve(ExitCode.USAGE);
  }
  io.err(`be ${command}: not implemented\n`);
  return Promise.resolve(ExitCode.INTERNAL);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), nodeIo(process.cwd()));
}

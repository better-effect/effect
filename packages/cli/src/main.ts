#!/usr/bin/env node
import { join } from 'node:path';
import { argv } from 'node:process';
import { runBenchCommand } from './bench-command.ts';
import { runCheckCommand, parseCheckArgs } from './check.ts';
import { ExitCode } from './exit-codes.ts';
import { nodeIo } from './node-ports.ts';
import type { Io } from './ports.ts';
import { loadProject } from './project.ts';
import { REPORT_DIR } from './report.ts';
import { parseUpgradeArgs, upgrade } from './upgrade.ts';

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

async function runCheck(args: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseCheckArgs(args);
  if (!parsed.ok) {
    io.err(`${parsed.message}\n`);
    return ExitCode.USAGE;
  }
  const project = await loadProject(io.cwd, 'packages', io);
  const outcome = await runCheckCommand(args, project, io);
  const text = `${outcome.lines.join('\n')}\n`;
  if (outcome.exitCode === ExitCode.USAGE || outcome.exitCode === ExitCode.INTERNAL) io.err(text);
  else io.out(text);
  return outcome.exitCode;
}

async function runUpgrade(args: readonly string[], io: Io): Promise<ExitCode> {
  const parsed = parseUpgradeArgs(args);
  if (!parsed.ok) {
    io.err(`${parsed.message}\n`);
    return ExitCode.USAGE;
  }
  return upgrade({ ...parsed.options, cwd: io.cwd }, io);
}

async function runReport(io: Io): Promise<ExitCode> {
  const path = join(io.cwd, REPORT_DIR, 'report.md');
  if (!(await io.fs.exists(path))) {
    io.err('No migration report found; run `be upgrade` first.\n');
    return ExitCode.USAGE;
  }
  io.out(await io.fs.readText(path));
  return ExitCode.OK;
}

export function main(args: readonly string[], io: Io): Promise<ExitCode> {
  const [command, ...rest] = args;
  if (command === '--help' || command === '-h') {
    io.out(USAGE);
    return Promise.resolve(ExitCode.OK);
  }
  if (command === undefined || !COMMANDS.includes(command)) {
    io.err(command === undefined ? USAGE : `Unknown command: ${command}\n\n${USAGE}`);
    return Promise.resolve(ExitCode.USAGE);
  }
  switch (command) {
    case 'upgrade':
      return runUpgrade(rest, io);
    case 'check':
      return runCheck(rest, io);
    case 'bench':
      return runBenchCommand(rest, io);
    default:
      return runReport(io);
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), nodeIo(process.cwd()));
}

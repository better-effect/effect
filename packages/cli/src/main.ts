#!/usr/bin/env node
import { join, posix } from 'node:path';
import { NamedError, op, runMain } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import { nodeIo } from './airlocks/node.ts';
import { commandLineArgs, entryPath, workingDirectory, writeStderr } from './airlocks/process.ts';
import { runBenchCommand } from './bench-command.ts';
import { runCheckCommand, parseCheckArgs } from './check.ts';
import { childCheck } from './check/child-check.ts';
import { ExitCode } from './exit-codes.ts';
import type { Io } from './ports.ts';
import { loadProject } from './project.ts';
import type { DetectEnv } from './polish/launchers.ts';
import { REPORT_DIR } from './report.ts';
import { choosePolish } from './upgrade/polish-choice.ts';
import { parseUpgradeArgs, upgrade } from './upgrade.ts';
import { runPlan } from './upgrade/plan.ts';

const NO_ENV: DetectEnv = Object.freeze({});

export const COMMANDS: readonly string[] = Object.freeze(['upgrade', 'check', 'bench', 'report']);

export const USAGE = `Usage: better-effect <command> [options]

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
  const ask = io.ask;
  const hooks = {
    check: childCheck,
    ...(ask === undefined ? {} : { interaction: { interactive: io.interactive === true, ask } }),
  };
  const outcome = await runCheckCommand(args, project, io, hooks);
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
  const { polishHarness, ...parsedOptions } = parsed.options;
  const options = { ...parsedOptions, cwd: io.cwd };
  if (options.plan !== undefined) {
    const planned = await runPlan(options, io, options.plan);
    io.out(planned.text);
    return planned.exitCode;
  }
  const chosen =
    polishHarness === undefined
      ? undefined
      : await choosePolish(polishHarness, io, io.env ?? NO_ENV);
  if (chosen !== undefined) io.err(`${chosen.line}\n`);
  const code = await upgrade({ ...options, ...chosen?.options }, io);
  io.out(await summaryOf(code, options.reportDir, io));
  return code;
}

const NO_REPORT_LINE = 'sites: no report was written';
const SITE_OUTCOMES: readonly string[] = Object.freeze([
  'exact',
  'inferred',
  'defaulted',
  'fallback',
]);

function propertyOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function sitesLine(report: string): string {
  const parsed: unknown = JSON.parse(report);
  if (parsed === null) {
    return NO_REPORT_LINE;
  }
  const byOutcome = propertyOf(propertyOf(parsed, 'summary'), 'byOutcome');
  const text = SITE_OUTCOMES.map((name) => {
    const count = propertyOf(byOutcome, name);
    return `${name} ${String(typeof count === 'number' ? count : 0)}`;
  }).join(' · ');
  return `sites: ${text}`;
}

async function summaryOf(code: ExitCode, reportDir: string, io: Io): Promise<string> {
  const read = await attempt(async () =>
    sitesLine(await io.fs.readText(join(io.cwd, reportDir, 'report.json'))),
  );
  const lines = [
    `better-effect upgrade: exit code ${String(code)}`,
    read.ok ? read.value : NO_REPORT_LINE,
    `report: ${posix.join(reportDir, 'report.md')}`,
  ];
  return `${lines.join('\n')}\n`;
}

async function runReport(io: Io): Promise<ExitCode> {
  const path = join(io.cwd, REPORT_DIR, 'report.md');
  if (!(await io.fs.exists(path))) {
    io.err('No migration report found; run `better-effect upgrade` first.\n');
    return ExitCode.USAGE;
  }
  io.out(await io.fs.readText(path));
  return ExitCode.OK;
}

export async function main(args: readonly string[], io: Io): Promise<ExitCode> {
  const [command, ...rest] = args;
  if (command === '--help' || command === '-h') {
    io.out(USAGE);
    return ExitCode.OK;
  }
  if (command === undefined || !COMMANDS.includes(command)) {
    io.err(command === undefined ? USAGE : `Unknown command: ${command}\n\n${USAGE}`);
    return ExitCode.USAGE;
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

const INTERNAL_ERROR_PREFIX = 'better-effect: internal error: ';
const UNSHOWABLE_REJECTION = 'the rejection value cannot be turned into text';

class CommandFailed extends NamedError('CommandFailed')<{ readonly code: number }> {}

async function internalErrorLine(error: unknown): Promise<string> {
  const detail = await attempt(() =>
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  );
  return `${INTERNAL_ERROR_PREFIX}${detail.ok ? detail.value : UNSHOWABLE_REJECTION}\n`;
}

export async function exitCodeOf(
  pending: Promise<number>,
  report: (text: string) => void,
): Promise<number> {
  const settled = await attempt(async () => await pending);
  if (settled.ok) {
    return settled.value;
  }
  await attempt(async () => {
    report(await internalErrorLine(settled.error));
  });
  return ExitCode.INTERNAL;
}

async function runCli(): Promise<number> {
  return main(commandLineArgs(), nodeIo(workingDirectory()));
}

async function startCli(): Promise<number> {
  return exitCodeOf(runCli(), writeStderr);
}

if (entryPath() === import.meta.filename) {
  runMain(
    op<{ errors: CommandFailed }>('better-effect')(async (context) => {
      const code = await startCli();
      return code === ExitCode.OK ? undefined : context.fail(new CommandFailed({ code }));
    }),
    { exitCode: ({ code }) => code, report: false, signals: [] },
  );
}

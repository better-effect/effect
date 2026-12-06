#!/usr/bin/env node
import { join, posix } from 'node:path';
import { argv } from 'node:process';
import { runBenchCommand } from './bench-command.ts';
import { runCheckCommand, parseCheckArgs } from './check.ts';
import { ExitCode } from './exit-codes.ts';
import { nodeIo } from './node-ports.ts';
import type { Io } from './ports.ts';
import { loadProject } from './project.ts';
import { REPORT_DIR } from './report.ts';
import { parseUpgradeArgs, upgrade } from './upgrade.ts';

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
  const hooks =
    ask === undefined ? undefined : { interaction: { interactive: io.interactive === true, ask } };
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
  const code = await upgrade({ ...parsed.options, cwd: io.cwd }, io);
  io.out(await summaryOf(code, parsed.options.reportDir, io));
  return code;
}

interface SummaryCounts {
  readonly summary?: { readonly byOutcome?: Readonly<Record<string, number>> };
}

/** Five lines at most: the exit code, the site counts by outcome and where the report is. */
async function summaryOf(code: ExitCode, reportDir: string, io: Io): Promise<string> {
  const lines = [`better-effect upgrade: exit code ${String(code)}`];
  try {
    const parsed: unknown = JSON.parse(
      await io.fs.readText(join(io.cwd, reportDir, 'report.json')),
    );
    const counts = (parsed as SummaryCounts).summary?.byOutcome ?? {};
    const text = ['exact', 'inferred', 'defaulted', 'fallback']
      .map((name) => `${name} ${String(counts[name] ?? 0)}`)
      .join(' · ');
    lines.push(`sites: ${text}`);
  } catch {
    lines.push('sites: no report was written');
  }
  lines.push(`report: ${posix.join(reportDir, 'report.md')}`);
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

const INTERNAL_ERROR_PREFIX = 'better-effect: internal error: ';
const UNSHOWABLE_REJECTION = 'the rejection value cannot be turned into text';

/** The report line of a rejection. A value that cannot be turned into text still gets a line. */
function internalErrorLine(error: unknown): string {
  try {
    const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
    return `${INTERNAL_ERROR_PREFIX}${detail}\n`;
  } catch {
    return `${INTERNAL_ERROR_PREFIX}${UNSHOWABLE_REJECTION}\n`;
  }
}

/** A sink that throws changes nothing: the exit code already says that the run failed. */
function reportRejection(error: unknown, report: (text: string) => void): void {
  try {
    report(internalErrorLine(error));
  } catch {
    // There is no second place to report to, and the caller still has to set the exit code.
  }
}

/** The exit code of a run; an unexpected rejection is reported and becomes the internal-error code. */
export const exitCodeOf: (
  pending: Promise<number>,
  report: (text: string) => void,
) => Promise<number> = async (pending, report) => {
  try {
    return await pending;
  } catch (error) {
    reportRejection(error, report);
    return ExitCode.INTERNAL;
  }
};

// A promise chain, because the published build has no top-level await.
if (argv[1] === import.meta.filename) {
  void exitCodeOf(main(argv.slice(2), nodeIo(process.cwd())), (text) => {
    process.stderr.write(text);
  }).then((code) => {
    process.exitCode = code;
  });
}

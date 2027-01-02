#!/usr/bin/env node
import { join, posix } from 'node:path';
import {
  causeOf,
  DEFAULT_SIGNALS,
  NamedError,
  op,
  panic,
  run,
  runMain,
  settle,
  settleSync,
} from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { nodeIo } from './node-host.ts';
import { workingDirectory, writeStderr } from './airlocks/process.ts';
import { commandLineArgs, entryPath } from './process-info.ts';
import { runCheckCommand, parseCheckArgs } from './check.ts';
import { childCheck } from './check/child-check.ts';
import { ExitCode } from './exit-codes.ts';
import type { Io } from './ports.ts';
import { loadProject } from './project.ts';
import type { DetectEnv } from './polish/launchers.ts';
import { choosePolish } from './upgrade/polish-choice.ts';
import { parseUpgradeArgs } from './upgrade/args.ts';
import { upgrade } from './upgrade.ts';
import { runPlan } from './upgrade/plan.ts';
import { isNumber, isRecord, propertyOf } from '@better-effect/kernel/guards';
import { projectBenchSummary } from './report-project-benches.ts';

const NO_ENV: DetectEnv = Object.freeze({});

export const COMMANDS: readonly string[] = Object.freeze(['upgrade', 'check']);

export const USAGE = `Usage: better-effect <command> [options]

Commands:
  upgrade   migrate Effect code to better-effect
              [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]
  check     verify a migrated tree
              [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]

Options:
  --help    show this text
`;

const runCheck = (args: readonly string[], io: Io): Op<ExitCode> =>
  op('runCheck')(async (ctx): Promise<ExitCode> => {
    const parsed = parseCheckArgs(args);
    if (parsed.kind === 'failure') {
      io.err(`${parsed.error}\n`);
      return ExitCode.USAGE;
    }
    if (parsed.kind !== 'ok') return panic(causeOf(parsed));
    const project = await ctx.use(loadProject(io.cwd, 'packages', io));
    const ask = io.ask;
    const hooks = {
      check: childCheck,
      warn: (line: string) => {
        io.err(`${line}\n`);
      },
      ...(ask === undefined ? {} : { interaction: { interactive: io.interactive === true, ask } }),
    };
    const outcome = await ctx.use(runCheckCommand(args, project, io, hooks));
    const text = `${outcome.lines.join('\n')}\n`;
    if (outcome.exitCode === ExitCode.USAGE || outcome.exitCode === ExitCode.INTERNAL) io.err(text);
    else io.out(text);
    return outcome.exitCode;
  });

const runUpgrade = (args: readonly string[], io: Io): Op<ExitCode> =>
  op('runUpgrade')(async (ctx): Promise<ExitCode> => {
    const parsed = parseUpgradeArgs(args);
    if (parsed.kind === 'invalid') {
      io.err(`${parsed.message}\n`);
      return ExitCode.USAGE;
    }
    const { polishHarness, ...options } = parsed.options;
    if (options.plan !== undefined) {
      const planned = await ctx.use(
        runPlan({ ...options, cwd: io.cwd }, io, options.plan, { signal: ctx.signal }),
      );
      if (planned.exitCode === ExitCode.OK) io.out(planned.text);
      else io.err(planned.text);
      return planned.exitCode;
    }
    const chosen =
      polishHarness === undefined
        ? undefined
        : await ctx.use(choosePolish(polishHarness, io, io.env ?? NO_ENV));
    if (chosen !== undefined) io.err(`${chosen.line}\n`);
    const code = await ctx.use(
      upgrade({ ...options, cwd: io.cwd, ...chosen?.options }, io, { signal: ctx.signal }),
    );
    io.out(await ctx.use(summaryOf(code, options.reportDir, io)));
    return code;
  });

const NO_REPORT_LINE = 'sites: no report was written';
const SITE_OUTCOMES: readonly string[] = Object.freeze([
  'exact',
  'inferred',
  'defaulted',
  'fallback',
]);

export function reportLines(report: string): readonly string[] {
  const parsed: unknown = JSON.parse(report);
  if (parsed === null) {
    return [NO_REPORT_LINE];
  }
  const byOutcome = propertyOf(propertyOf(parsed, 'summary', isRecord), 'byOutcome', isRecord);
  const text = SITE_OUTCOMES.map((name) => {
    const count = propertyOf(byOutcome, name, isNumber);
    return `${name} ${String(count ?? 0)}`;
  }).join(' · ');
  const benches = projectBenchSummary(propertyOf(parsed, 'harness', isRecord));
  return [`sites: ${text}`, ...(benches === undefined ? [] : [benches])];
}

const summaryOf = (code: ExitCode, reportDir: string, io: Io): Op<string> =>
  op('summaryOf')(async (ctx): Promise<string> => {
    const read = await ctx.use(
      settle(
        op('readReportLines')(async () =>
          reportLines(await io.fs.readText(join(io.cwd, reportDir, 'report.json'))),
        ),
      ),
    );
    if (read.kind === 'aborted') return panic(read.reason);
    const lines = [
      `better-effect upgrade: exit code ${String(code)}`,
      ...(read.kind === 'ok' ? read.value : [NO_REPORT_LINE]),
      `report: ${posix.join(reportDir, 'report.md')}`,
    ];
    return `${lines.join('\n')}\n`;
  });

export const main = (args: readonly string[], io: Io): Op<ExitCode> =>
  op('main')(async (ctx): Promise<ExitCode> => {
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
        return ctx.use(runUpgrade(rest, io));
      case 'check':
        return ctx.use(runCheck(rest, io));
      default:
        return ExitCode.USAGE;
    }
  });

const INTERNAL_ERROR_PREFIX = 'better-effect: internal error: ';
const UNSHOWABLE_REJECTION = 'the rejection value cannot be turned into text';

class CommandFailed extends NamedError('CommandFailed')<{ readonly code: number }> {}

async function awaited(pending: Promise<number>): Promise<Result<number, never>> {
  return run(op('awaitExitCode')(async () => await pending));
}

function reportSafely(report: (text: string) => void, text: string): Result<void, never> {
  return settleSync(() => {
    report(`${INTERNAL_ERROR_PREFIX}${text}\n`);
  });
}

export const exitCodeOf = (pending: Promise<number>, report: (text: string) => void): Op<number> =>
  op('exitCodeOf')(async (ctx): Promise<number> => {
    const settled = await awaited(pending);
    if (settled.kind === 'ok') {
      return settled.value;
    }
    const error = causeOf(settled);
    if (ctx.signal.aborted && error === ctx.signal.reason) return panic(error);
    const detail = settleSync(() =>
      error instanceof Error ? (error.stack ?? error.message) : String(error),
    );
    reportSafely(report, detail.kind === 'ok' ? detail.value : UNSHOWABLE_REJECTION);
    return ExitCode.INTERNAL;
  });

const runCli = (args: readonly string[]): Op<number> =>
  op('runCli')(async (ctx): Promise<number> => {
    const cwd = workingDirectory();
    if (cwd.kind !== 'ok') return panic(causeOf(cwd));
    return ctx.use(main(args, nodeIo(cwd.value)));
  });

const startCli = (args: readonly string[]): Op<number> =>
  op('startCli')(async (ctx): Promise<number> =>
    ctx.use(
      exitCodeOf(ctx.use(runCli(args)), (text) => {
        const written = writeStderr(text);
        if (written.kind !== 'ok') panic(causeOf(written));
      }),
    ),
  );

if (entryPath() === import.meta.filename) {
  const args = commandLineArgs();
  const stopping =
    args[0] === 'upgrade'
      ? { signals: { once: DEFAULT_SIGNALS }, exitTimeout: Number.POSITIVE_INFINITY }
      : { signals: [] };
  runMain(
    op<{ errors: CommandFailed }>('better-effect')(async (context) => {
      const code = await context.use(startCli(args));
      return code === ExitCode.OK ? undefined : context.fail(new CommandFailed({ code }));
    }),
    { exitCode: ({ code }) => code, report: false, ...stopping },
  );
}

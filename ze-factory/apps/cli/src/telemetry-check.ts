import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { constant, lineOf, SHORT_LIMIT, within } from './check-line.ts';
import type { CheckLimit, CheckLine } from './check-line.ts';
import type { Command, DirectorConfig } from '@better-effect/zf-model';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { Exec } from '@better-effect/zf-ports';

export const SETUP_LIMIT_MS = 300_000;
export const MAX_REASONS = 3;

const NAME = 'telemetry';
const CHECK_ID = '13';
const FAIL_LINE: Readonly<RegExp> = Object.freeze(/^FAIL(\s|$)/u);
const NOT_A_HARNESS: readonly string[] = Object.freeze(['T3 Code']);

export function telemetryRoster(plugins: readonly HarnessPlugin[]): readonly string[] {
  return plugins
    .filter((plugin) => plugin.session.profileHome === undefined)
    .map((plugin) => plugin.displayName);
}

export function telemetrySkips(plugins: readonly HarnessPlugin[]): readonly string[] {
  return plugins
    .filter((plugin) => plugin.session.profileHome !== undefined)
    .map((plugin) => `--skip=${plugin.telemetry.id}`);
}

export interface TelemetryInput {
  readonly config: DirectorConfig;
  readonly mainClone: string;
  readonly dryRun: boolean;
  readonly roster: readonly string[];
  readonly known: readonly string[];
  readonly skips: readonly string[];
  readonly limit?: CheckLimit;
}
export interface TelemetryStep {
  readonly line: CheckLine;
  readonly ok: boolean;
  readonly enabled: string | undefined;
}

function startsWithName(text: string, name: string): boolean {
  return text === name || text.startsWith(`${name} `) || text.startsWith(`${name}:`);
}

function failLinesOf(stdout: string): readonly string[] {
  return stdout.split('\n').filter((line) => FAIL_LINE.test(line));
}

export function failuresOf(
  stdout: string,
  wanted: readonly string[],
  known: readonly string[],
): readonly string[] {
  const named = [...known, ...NOT_A_HARNESS];
  return failLinesOf(stdout)
    .map((line) => line.slice('FAIL'.length).trim())
    .filter((text) => {
      const owner = named.find((name) => startsWithName(text, name));
      return owner === undefined || wanted.includes(owner);
    });
}

function reasonsOf(failures: readonly string[]): string {
  const shown = failures.slice(0, MAX_REASONS).join('; ');
  return failures.length > MAX_REASONS ? `${shown}; and more` : shown;
}

function probe(
  input: TelemetryInput,
  exec: Exec,
  command: Command,
  limit: CheckLimit,
): Op<readonly string[]> {
  const [program, ...args] = command;
  const unusable: readonly string[] = ['the command did not run'];
  if (program === undefined) return constant('telemetry-no-command', unusable);
  const ran = map(
    exec({ command: program, args, cwd: input.mainClone, timeout: limit.ms }),
    (output): readonly string[] => {
      const failures = failuresOf(output.stdout, input.roster, input.known);
      if (failures.length > 0 || output.code === 0) return failures;
      if (failLinesOf(output.stdout).length > 0) return failures;
      return [`the command exited with ${String(output.code)}`];
    },
  );
  return within(
    orElse(ran, () => constant('telemetry-failed', unusable)),
    ['the command did not answer in time'],
    limit,
  );
}

function stopLine(input: TelemetryInput, after: readonly string[]): CheckLine {
  return lineOf(
    CHECK_ID,
    NAME,
    'FAIL',
    `not configured after the enable step (${reasonsOf(after)})`,
    `follow ${input.config.telemetryDoc}`,
  );
}

export function telemetryStep(input: TelemetryInput, exec: Exec): Op<TelemetryStep> {
  return op('telemetry-step')(async (ctx): Promise<TelemetryStep> => {
    const limit = input.limit ?? SHORT_LIMIT;
    const before = await ctx.use(probe(input, exec, input.config.telemetryCheck, limit));
    if (before.length === 0) {
      return { line: lineOf(CHECK_ID, NAME, 'OK', 'configured'), ok: true, enabled: undefined };
    }
    const what = reasonsOf(before);
    if (input.dryRun) {
      const detail = `not configured; a run without --dry-run would enable it (${what})`;
      return { line: lineOf(CHECK_ID, NAME, 'WARN', detail), ok: false, enabled: undefined };
    }
    const setup = [...input.config.telemetrySetup, ...input.skips];
    await ctx.use(probe(input, exec, setup, { ms: SETUP_LIMIT_MS, retries: 0 }));
    const after = await ctx.use(probe(input, exec, input.config.telemetryCheck, limit));
    if (after.length > 0) return { line: stopLine(input, after), ok: false, enabled: undefined };
    return {
      line: lineOf(CHECK_ID, NAME, 'OK', `enabled now (${what})`),
      ok: true,
      enabled: what,
    };
  });
}

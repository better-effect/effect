import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { settleSync } from '@better-effect/kernel';
import { DEFAULT_LIMITS, defaultDirectory, report } from '@better-effect/tools-otel-report';
import type { SessionTelemetry, WorkerRow } from '@better-effect/tools-otel-report';
import { DEFAULT_REPOSITORY } from '@better-effect/tools-pick';
import { inspectWorktree, listWorktrees, mainClone, topLevel } from './airlocks/git.ts';
import { harnessProcesses } from './airlocks/processes.ts';
import { runsOfDatabase, runsOfFile } from './airlocks/runs.ts';
import { sessionDirectory } from './airlocks/session-files.ts';
import { claims, pullsByIssue } from './airlocks/tracker.ts';
import { diagnose, isFault, nameOfWorktree } from './diagnose.ts';
import type { Facts, SlotRuns, Worktree } from './model.ts';
import { detailOfRow, isShownRow, selfText, tableOfRows } from './render.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'worker-report:';
export const DEFAULT_WINDOW = 120;
export const MILLIS_IN_MINUTE = 60_000;
export const T3_DATA_VARIABLE = 'T3_STATE_FILE';
export const USAGE =
  'usage: worker-report [--self] [--window <minutes>] [--slot <id>] [--issue <n>] [--runs <file>] [--dir <folder>] [--repo <owner/name>] [--no-tracker] [--all] [--json]';

export interface Options {
  readonly self: boolean;
  readonly window: number;
  readonly slot: string | undefined;
  readonly issue: number | undefined;
  readonly runs: string | undefined;
  readonly directory: string | undefined;
  readonly repository: string;
  readonly tracker: boolean;
  readonly all: boolean;
  readonly json: boolean;
}

export interface Environment {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly now: number;
}

export interface Outcome {
  readonly code: number;
  readonly text: string;
}

export function parseOptions(args: readonly string[]): Options | undefined {
  const parsed = settleSync(() =>
    parseArgs({
      args: [...args],
      options: {
        self: { type: 'boolean' },
        window: { type: 'string' },
        slot: { type: 'string' },
        issue: { type: 'string' },
        runs: { type: 'string' },
        dir: { type: 'string' },
        repo: { type: 'string' },
        'no-tracker': { type: 'boolean' },
        all: { type: 'boolean' },
        json: { type: 'boolean' },
      },
      strict: true,
      allowPositionals: false,
    }),
  );
  if (parsed.kind !== 'ok') return undefined;
  const values = parsed.value.values;
  const window = Number(values.window ?? DEFAULT_WINDOW);
  const issue = values.issue === undefined ? undefined : Number(values.issue);
  if (!Number.isFinite(window) || window <= 0) return undefined;
  if (issue !== undefined && !Number.isInteger(issue)) return undefined;
  return {
    self: values.self === true,
    window: window * MILLIS_IN_MINUTE,
    slot: values.slot,
    issue,
    runs: values.runs,
    directory: values.dir,
    repository: values.repo ?? DEFAULT_REPOSITORY,
    tracker: values['no-tracker'] !== true,
    all: values.all === true,
    json: values.json === true,
  };
}

function selfCheck(environment: Environment): Outcome {
  const root = topLevel(environment.cwd);
  if (root.kind !== 'ok')
    return { code: EXIT_FAILURE, text: `${LINE_PREFIX} not in a git worktree` };
  const inspected = inspectWorktree({ path: root.value, branch: undefined });
  if (inspected.kind !== 'ok') {
    return { code: EXIT_FAILURE, text: `${LINE_PREFIX} the worktree cannot be read` };
  }
  const worktree = inspected.value;
  const clean =
    worktree.changed.length === 0 && worktree.unpushed === 0 && worktree.broken === undefined;
  return { code: clean ? EXIT_PASS : EXIT_FAILURE, text: selfText(worktree) };
}

function itemWorktrees(cwd: string): readonly Worktree[] | undefined {
  const clone = mainClone(cwd);
  if (clone.kind !== 'ok') return undefined;
  const listed = listWorktrees(clone.value);
  if (listed.kind !== 'ok') return undefined;
  return listed.value
    .filter((worktree) => nameOfWorktree(worktree.path) !== undefined)
    .flatMap((worktree) => {
      const inspected = inspectWorktree(worktree);
      return inspected.kind === 'ok' ? [inspected.value] : [];
    });
}

function directoriesOf(
  sessions: readonly SessionTelemetry[],
  now: number,
): ReadonlyMap<string, string> {
  const directories = new Map<string, string>();
  const seen = new Set<string>();
  for (const session of sessions) {
    const slot = session.slot ?? session.key.sessionID;
    if (seen.has(slot)) continue;
    seen.add(slot);
    const directory = sessionDirectory(homedir(), session.key.harness, session.key.sessionID, now);
    if (directory !== undefined) directories.set(session.key.sessionID, directory);
  }
  return directories;
}

function runsOf(
  options: Options,
  environment: Environment,
): { readonly runs: readonly SlotRuns[] | undefined; readonly source: string } {
  if (options.runs !== undefined) {
    const read = runsOfFile(options.runs);
    return { runs: read.kind === 'ok' ? read.value : undefined, source: 'file' };
  }
  const file =
    environment.env[T3_DATA_VARIABLE] ?? join(homedir(), '.t3', 'userdata', 'statev2.sqlite');
  const read = runsOfDatabase(file);
  return read.kind === 'ok'
    ? { runs: read.value, source: 't3-data' }
    : { runs: undefined, source: 'no-data' };
}

export function gatherFacts(options: Options, environment: Environment): Facts {
  const telemetry = report(
    {
      directory: options.directory ?? defaultDirectory(environment.env),
      window: options.window,
      limits: DEFAULT_LIMITS,
      slot: undefined,
      session: undefined,
      all: true,
      json: false,
    },
    environment.now,
  );
  const sessions = telemetry.kind === 'ok' ? telemetry.value.sessions : undefined;
  const processes = harnessProcesses();
  const claimed = options.tracker ? claims(options.repository) : undefined;
  const runs = runsOf(options, environment);
  return {
    now: environment.now,
    sessions,
    directories: directoriesOf(sessions ?? [], environment.now),
    processes: processes.kind === 'ok' ? processes.value : undefined,
    worktrees: itemWorktrees(environment.cwd),
    claims: claimed?.kind === 'ok' ? claimed.value : undefined,
    pulls: options.tracker ? pullsByIssue(options.repository) : new Map(),
    runs: runs.runs,
    runsSource: runs.source,
  };
}

function sourcesLine(facts: Facts): string {
  const state = (value: unknown): string => (value === undefined ? 'no-data' : 'ok');
  return `sources: telemetry ${state(facts.sessions)}, processes ${state(facts.processes)}, worktrees ${state(facts.worktrees)}, claims ${state(facts.claims)}, runs ${facts.runsSource}`;
}

export function textOfRows(rows: readonly WorkerRow[], facts: Facts, options: Options): string {
  const chosen = rows
    .filter((row) => options.slot === undefined || row.worker === options.slot)
    .filter((row) => options.issue === undefined || row.issue === options.issue);
  if (options.json) {
    return JSON.stringify(
      { now: facts.now, runsSource: facts.runsSource, rows: chosen },
      undefined,
      1,
    );
  }
  if (options.slot !== undefined || options.issue !== undefined) {
    return chosen
      .map((row) =>
        detailOfRow(
          row,
          facts.worktrees?.find((worktree) => worktree.path === row.worktree),
          facts.now,
        ),
      )
      .join('\n\n');
  }
  const shown = options.all ? chosen : chosen.filter((row) => isShownRow(row));
  const faults = chosen.filter((row) => isFault(row)).length;
  return [
    tableOfRows(shown, facts.now),
    `${String(faults)} rows with a fault, ${String(chosen.length)} rows in all (--all)`,
    sourcesLine(facts),
  ].join('\n');
}

export function run(args: readonly string[], environment: Environment): Outcome {
  const options = parseOptions(args);
  if (options === undefined) return { code: EXIT_USAGE, text: USAGE };
  if (options.self) return selfCheck(environment);
  const facts = gatherFacts(options, environment);
  const unread = [facts.sessions, facts.processes, facts.worktrees, facts.claims].every(
    (source) => source === undefined,
  );
  if (unread) return { code: EXIT_FAILURE, text: `${LINE_PREFIX} no source can be read` };
  return { code: EXIT_PASS, text: textOfRows(diagnose(facts), facts, options) };
}

export function main(args: readonly string[], environment: Environment): number {
  const outcome = run(args, environment);
  const print = outcome.code === EXIT_PASS ? console.log : console.error;
  print(outcome.text);
  return outcome.code;
}

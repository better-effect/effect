import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_LIMITS,
  defaultDirectory,
  parseFlags,
  report,
  textFlag,
} from '@better-effect/tools-otel-report';
import type { FlagKinds, SessionTelemetry, WorkerRow } from '@better-effect/tools-otel-report';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import { DEFAULT_PRICES } from '@better-effect/zf-pricing';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_REPOSITORY, ghCall } from '@better-effect/tools-pick';
import { readDirectorFiles } from './airlocks/director-state.ts';
import { gitRunOf } from './airlocks/git-run.ts';
import { harnessProcesses } from './airlocks/processes.ts';
import { runsOfDatabase, runsOfFile } from './airlocks/runs.ts';
import { sessionDirectory } from './airlocks/session-files.ts';
import { claims, pullsByIssue } from './airlocks/tracker.ts';
import type { GhRead } from './airlocks/tracker.ts';
import { costReport } from './cost-run.ts';
import { configVerdictOf, refusalText } from './config-check.ts';
import { inspectOne, topLevelOf } from './git-facts.ts';
import { hardenedSelf } from './self-hardened.ts';
import { directorFactsOf, directorHome, recordedIssues } from './director-rows.ts';
import { diagnose, isFault, leftoverWorktrees, nameOfWorktree } from './diagnose.ts';
import type {
  DirectorFacts,
  Facts,
  HarnessProcess,
  RepositoryFacts,
  RunSource,
  TrackerFacts,
  Worktree,
} from './model.ts';
import { inspectWorktrees, repositoryFacts } from './repository.ts';
import { readSources } from './sources.ts';
import { detailOfRow, isShownRow, selfText, tableOfRows } from './render.ts';

export type { TrackerFacts } from './model.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'worker-report:';
export const DEFAULT_WINDOW = 120;
export const DEFAULT_COST_WINDOW = 1440;
export const MILLIS_IN_MINUTE = 60_000;
export const T3_DATA_VARIABLE = 'T3_STATE_FILE';
export const USAGE =
  'usage: worker-report [--self [--tracked-only] [--main-clone <path>]] [--window <minutes>] [--slot <id>] [--issue <n>] [--runs <file>] [--dir <folder>] [--repo <owner/name>] [--no-tracker] [--all] [--json] [--cost] [--prices <file>]';

export interface Options {
  readonly self: boolean;
  readonly trackedOnly: boolean;
  readonly mainClone: string | undefined;
  readonly window: number;
  readonly slot: string | undefined;
  readonly issue: number | undefined;
  readonly runs: string | undefined;
  readonly directory: string | undefined;
  readonly repository: string;
  readonly tracker: boolean;
  readonly all: boolean;
  readonly json: boolean;
  readonly cost: boolean;
  readonly prices: string | undefined;
}

export interface Environment {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly now: number;
  readonly tracker?: TrackerFacts;
  readonly tracking?: Op<TrackerFacts>;
  readonly read?: GhRead;
}

export interface Outcome {
  readonly code: number;
  readonly text: string;
}

const FLAGS: FlagKinds = Object.freeze({
  self: 'boolean',
  'tracked-only': 'boolean',
  'main-clone': 'string',
  window: 'string',
  slot: 'string',
  issue: 'string',
  runs: 'string',
  dir: 'string',
  repo: 'string',
  'no-tracker': 'boolean',
  all: 'boolean',
  json: 'boolean',
  cost: 'boolean',
  prices: 'string',
});

export function parseOptions(args: readonly string[]): Options | undefined {
  const values = parseFlags(args, FLAGS);
  if (values === undefined) return undefined;
  const cost = values['cost'] === true;
  const window = Number(
    textFlag(values, 'window') ?? (cost ? DEFAULT_COST_WINDOW : DEFAULT_WINDOW),
  );
  const issueText = textFlag(values, 'issue');
  const issue = issueText === undefined ? undefined : Number(issueText);
  if (!Number.isFinite(window) || window <= 0) return undefined;
  if (issue !== undefined && !Number.isInteger(issue)) return undefined;
  return {
    self: values['self'] === true,
    trackedOnly: values['tracked-only'] === true,
    mainClone: textFlag(values, 'main-clone'),
    window: window * MILLIS_IN_MINUTE,
    slot: textFlag(values, 'slot'),
    issue,
    runs: textFlag(values, 'runs'),
    directory: textFlag(values, 'dir'),
    repository: textFlag(values, 'repo') ?? DEFAULT_REPOSITORY,
    tracker: values['no-tracker'] !== true,
    all: values['all'] === true,
    json: values['json'] === true,
    cost,
    prices: textFlag(values, 'prices'),
  };
}

const selfCheck = (environment: Environment, options: Options): Op<Outcome> =>
  op('selfCheck')(async (ctx) => {
    const { trackedOnly, mainClone } = options;
    if (mainClone !== undefined) {
      return ctx.use(
        hardenedSelf({ env: environment.env, cwd: environment.cwd, mainClone, trackedOnly }),
      );
    }
    const unpinned = gitRunOf(environment.env);
    const root = await topLevelOf(environment.cwd, unpinned);
    if (root === undefined) {
      return { code: EXIT_FAILURE, text: `${LINE_PREFIX} not in a git worktree` };
    }
    const verdict = await configVerdictOf(root, unpinned);
    if (verdict.kind === 'unreadable') {
      return { code: EXIT_FAILURE, text: `${LINE_PREFIX} the worktree cannot be read` };
    }
    if (verdict.kind === 'refused') {
      return {
        code: EXIT_FAILURE,
        text: `${LINE_PREFIX} ${refusalText(root, verdict.scope, verdict.key)}`,
      };
    }
    const worktree = await ctx.use(
      inspectOne({ path: root, branch: undefined }, unpinned, trackedOnly),
    );
    if (worktree === undefined) {
      return { code: EXIT_FAILURE, text: `${LINE_PREFIX} the worktree cannot be read` };
    }
    const clean =
      worktree.changed.length === 0 && worktree.unpushed === 0 && worktree.broken === undefined;
    return { code: clean ? EXIT_PASS : EXIT_FAILURE, text: selfText(worktree) };
  });

function emptyTracker(): TrackerFacts {
  return { claims: undefined, pulls: new Map() };
}

export function readTracker(options: Options, read: GhRead = ghCall): Op<TrackerFacts> {
  return op('read-tracker')(async (ctx) => {
    if (!options.tracker) return emptyTracker();
    const claimed = await ctx.use(settle(claims(options.repository, read)));
    if (claimed.kind !== 'ok' && claimed.kind !== 'failure') return panic(causeOf(claimed));
    const pulls = await ctx.use(pullsByIssue(options.repository, read));
    return { claims: claimed.kind === 'ok' ? claimed.value : undefined, pulls };
  });
}

const directoriesOf = (
  sessions: readonly SessionTelemetry[],
  now: number,
): Op<ReadonlyMap<string, string>> =>
  op('directoriesOf')(async () => {
    const directories = new Map<string, string>();
    const seen = new Set<string>();
    for (const session of sessions) {
      const slot = session.slot ?? session.key.sessionID;
      if (seen.has(slot)) continue;
      seen.add(slot);
      const { harness, sessionID } = session.key;
      const found = sessionDirectory(OTEL_ENTRIES, homedir(), harness, sessionID, now);
      const directory = found.kind === 'ok' ? found.value : undefined;
      if (directory !== undefined) directories.set(sessionID, directory);
    }
    return Promise.resolve(directories);
  });

const COMMAND_MARK = ': Command failed:';

function reasonLine(reason: string): string {
  const lines = reason.split('\n').map((line) => line.trim());
  const first = lines[0] ?? '';
  const sqlite = lines.slice(1).find((line) => line.startsWith('Error:'));
  if (sqlite === undefined) return first;
  const cut = first.indexOf(COMMAND_MARK);
  return cut < 0 ? sqlite : `${first.slice(0, cut)}: ${sqlite}`;
}

export function noData(reason: string): string {
  const line = reasonLine(reason);
  return line === '' ? 'no-data' : `no-data (${line})`;
}

const runsOf = (options: Options, environment: Environment): Op<RunSource> =>
  op('runsOf')(async () => {
    const file =
      environment.env[T3_DATA_VARIABLE] ?? join(homedir(), '.t3', 'userdata', 'statev2.sqlite');
    const read =
      options.runs === undefined
        ? runsOfDatabase(file, environment.now, options.window)
        : runsOfFile(options.runs);
    if (read.kind === 'ok') {
      return Promise.resolve({
        ...read.value,
        source: options.runs === undefined ? 't3-data' : 'file',
      });
    }
    const reason = read.kind === 'failure' ? read.error.message : '';
    return Promise.resolve({ runs: undefined, links: undefined, source: noData(reason) });
  });

const sessionsOf = (
  options: Options,
  environment: Environment,
): Op<readonly SessionTelemetry[] | undefined> =>
  op('sessionsOf')(async (ctx) => {
    const telemetry = await ctx.use(
      report(
        OTEL_ENTRIES,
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
      ),
    );
    return telemetry.kind === 'ok' ? telemetry.value.sessions : undefined;
  });

const processesOf = (): Op<readonly HarnessProcess[] | undefined> =>
  op('processesOf')(async (ctx) => ctx.use(harnessProcesses(OTEL_ENTRIES)));

const directorOf = (environment: Environment): Op<DirectorFacts | undefined> =>
  op('directorOf')(async () => {
    const read = readDirectorFiles(directorHome(environment.env));
    return Promise.resolve(read.kind === 'ok' ? directorFactsOf(read.value) : undefined);
  });

const trackerOf = (environment: Environment): Op<TrackerFacts> =>
  op('trackerOf')(async (ctx) => {
    if (environment.tracker !== undefined) return environment.tracker;
    return environment.tracking === undefined ? emptyTracker() : ctx.use(environment.tracking);
  });

const worktreesOf = (
  repository: RepositoryFacts,
  tracker: TrackerFacts,
  director: DirectorFacts | undefined,
): Op<readonly Worktree[] | undefined> =>
  op('worktreesOf')(async (ctx) => {
    if (repository.listed === undefined) return undefined;
    const wanted = new Set([
      ...(tracker.claims ?? []).map((claim) => claim.issue),
      ...tracker.pulls.keys(),
      ...recordedIssues(director),
    ]);
    const branches = repository.remoteBranches;
    const chosen = repository.listed.filter((worktree) => {
      const issue = nameOfWorktree(worktree.path)?.issue;
      if (issue === undefined) return false;
      return branches === undefined || wanted.has(issue) || branches.has(`issue-${String(issue)}`);
    });
    return ctx.use(inspectWorktrees(chosen));
  });

export const gatherFacts = (options: Options, environment: Environment): Op<Facts> =>
  op('gatherFacts')(async (ctx) => {
    const found = await ctx.use(
      readSources({
        tracker: trackerOf(environment),
        repository: repositoryFacts(environment.cwd, undefined, {
          repository: options.repository,
          env: environment.env,
        }),
        processes: processesOf(),
        runs: runsOf(options, environment),
        sessions: sessionsOf(options, environment),
        director: directorOf(environment),
      }),
    );
    const { tracker, repository, runs } = found;
    return {
      now: environment.now,
      entries: OTEL_ENTRIES,
      sessions: found.sessions,
      directories: await ctx.use(directoriesOf(found.sessions ?? [], environment.now)),
      processes: found.processes,
      worktrees: await ctx.use(worktreesOf(repository, tracker, found.director)),
      remoteBranches: repository.remoteBranches,
      mainClone: repository.mainClone,
      ...tracker,
      runs: runs.runs,
      runsSource: runs.source,
      links: runs.links,
      director: found.director,
    };
  });

function sourcesLine(facts: Facts): string {
  const state = (value: unknown): string => (value === undefined ? 'no-data' : 'ok');
  return `sources: telemetry ${state(facts.sessions)}, processes ${state(facts.processes)}, worktrees ${state(facts.worktrees)}, claims ${state(facts.claims)}, runs ${facts.runsSource}, director ${state(facts.director)}`;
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
          facts.runs?.find((runs) => runs.slot === row.worker),
        ),
      )
      .join('\n\n');
  }
  const shown = options.all ? chosen : chosen.filter((row) => isShownRow(row));
  const faults = chosen.filter((row) => isFault(row)).length;
  const leftover = leftoverWorktrees(facts).length;
  return [
    tableOfRows(shown, facts.now),
    `${String(faults)} rows with a fault, ${String(chosen.length)} rows in all (--all)`,
    ...(leftover === 0
      ? []
      : [`${String(leftover)} changed worktrees of work with no open branch or PR are not listed`]),
    sourcesLine(facts),
  ].join('\n');
}

const costOf = (options: Options, environment: Environment): Op<Outcome> =>
  op('costOf')(async (ctx) => {
    const source = await ctx.use(runsOf(options, environment));
    const cost = await ctx.use(
      costReport({
        directory: options.directory ?? defaultDirectory(environment.env),
        window: options.window,
        now: environment.now,
        repository: options.repository,
        prices: options.prices ?? DEFAULT_PRICES,
        json: options.json,
        runs: source.runs,
        links: source.links,
        read: environment.read,
      }),
    );
    return { code: cost.ok ? EXIT_PASS : EXIT_FAILURE, text: cost.text };
  });

export function noSourceRead(facts: Facts): boolean {
  return [facts.sessions, facts.processes, facts.worktrees, facts.claims, facts.director].every(
    (source) => source === undefined,
  );
}

export const run = (args: readonly string[], environment: Environment): Op<Outcome> =>
  op('run')(async (ctx) => {
    const options = parseOptions(args);
    if (options === undefined) return { code: EXIT_USAGE, text: USAGE };
    if (options.self) return ctx.use(selfCheck(environment, options));
    if (options.cost) return ctx.use(costOf(options, environment));
    const facts = await ctx.use(gatherFacts(options, environment));
    if (noSourceRead(facts))
      return { code: EXIT_FAILURE, text: `${LINE_PREFIX} no source can be read` };
    return { code: EXIT_PASS, text: textOfRows(diagnose(facts), facts, options) };
  });

export function workerReport(args: readonly string[], environment: Environment): Op<Outcome> {
  return op('worker-report')(async (ctx) => {
    const options = parseOptions(args);
    if (options === undefined || options.self || options.cost || !options.tracker) {
      return ctx.use(run(args, environment));
    }
    return ctx.use(run(args, { ...environment, tracking: readTracker(options, environment.read) }));
  });
}

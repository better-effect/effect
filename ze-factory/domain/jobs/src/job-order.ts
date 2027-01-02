import { all } from '@better-effect/core';
import { err, ok, op } from '@better-effect/kernel';
import type { Clock, Op, OpResult } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import {
  RUN_FILES,
  ResultInvalid,
  HOME_FILES,
  LEASE_MS,
  NO_LIMIT,
  isoOf,
  tried,
} from '@better-effect/zf-model';
import type {
  JobResult,
  TrackerComment,
  StateError,
  Command,
  DirectorState,
  JobName,
} from '@better-effect/zf-model';
import { jobResultProblems } from '@better-effect/zf-work-order';
import type {
  DirectorFiles,
  Exec,
  IssueTrackerPort,
  Log,
  TrackerPacing,
} from '@better-effect/zf-ports';
import type { StateCell } from '@better-effect/zf-state';
import { JOB_LEASE_WORD, START_WORDS, END_WORDS } from '@better-effect/zf-process-rules';
import { INTAKE_FILE, applyTake, logMissing, readIntake } from './job-intake.ts';
import type { IntakeFile, IntakeMention, IntakePorts, IntakeRead } from './job-intake.ts';
import { takeIntake } from './intake-take.ts';
import {
  EVENTS_TAIL,
  JOB_PHRASE,
  NO_NOTE,
  SUMMARY_MAX,
  TEAM_STATE_FILE,
  intakeLine,
  jobLine,
  jobOrderText,
} from './job-order-text.ts';
import type { JobOrderInput } from './job-order-text.ts';

export {
  EVENTS_TAIL,
  JOB_PHRASE,
  NO_NOTE,
  SUMMARY_MAX,
  TEAM_STATE_FILE,
  intakeLine,
  jobLine,
  jobOrderText,
};
export type { JobOrderInput };

export const TEAM_WINDOW_MS = 86_400_000;

export const REPORT_LIMIT_MS = 90_000;
const JSON_INDENT = 2;
const REPORT_CONCURRENCY = 2;
const LOG_PREFIXES: readonly string[] = Object.freeze([
  `${START_WORDS} `,
  `${END_WORDS} `,
  `${JOB_LEASE_WORD} `,
]);

export interface JobConfig {
  readonly mainClone: string;
  readonly home: string;
  readonly jobTasks: Readonly<Record<JobName, string>>;
  readonly workerReport: Command;
  readonly otelReport: Command;
  readonly hostRules: readonly string[];
  readonly intake?: IntakePolicy;
}
export interface IntakePolicy {
  readonly runnerTakes: boolean;
  readonly skipIdlePass: boolean;
  readonly batch?: number;
}
export type ReportOut =
  | { readonly ok: true; readonly text: string; readonly json: unknown }
  | { readonly ok: false; readonly error: string };
export interface LogLine {
  readonly at: string;
  readonly author: string;
  readonly line: string;
}
export interface TeamState {
  readonly version: 1;
  readonly at: string;
  readonly login: string;
  readonly machine: string;
  readonly state: DirectorState;
  readonly events: readonly unknown[];
  readonly reports: { readonly workers: ReportOut; readonly otel: ReportOut };
  readonly sweepLog: {
    readonly issue: number;
    readonly lines: readonly LogLine[];
    readonly leases: readonly LogLine[];
  };
}
export interface JobOrderPorts {
  readonly exec: Exec;
  readonly files: Pick<DirectorFiles, 'runs' | 'readText'>;
  readonly tracker: IssueTrackerPort & Pick<TrackerPacing, 'heldItems' | 'budget'>;
  readonly intake?: IntakePorts;
  readonly state: StateCell;
  readonly config: JobConfig;
  readonly clock: Clock;
  readonly log: Log;
}
export interface WrittenOrder {
  readonly orderFile: string;
  readonly resultFile: string;
  readonly idle: boolean;
  readonly takenCount: number;
}
interface IntakeOutcome {
  readonly mention: IntakeMention;
  readonly idle: boolean;
  readonly takenCount: number;
}

export function eventsTail(text: string | undefined, count: number): readonly unknown[] {
  if (text === undefined || count <= 0) return [];
  const values: unknown[] = [];
  let end = text.length;
  while (end > 0 && values.length < count) {
    const start = text.lastIndexOf('\n', end - 1) + 1;
    const line = text.slice(start, end);
    end = start - 1;
    if (line.trim() === '') continue;
    const parsed = parseJson(line);
    if (parsed.kind === 'ok') values.push(parsed.value);
  }
  return values.toReversed();
}

function firstLineOf(comment: TrackerComment): string {
  return comment.body.split('\n')[0]?.trim() ?? '';
}

function isTeamLine(line: string): boolean {
  return LOG_PREFIXES.some((prefix) => line.startsWith(prefix));
}

function byAge(a: TrackerComment, b: TrackerComment): number {
  const gap = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return gap === 0 ? a.id - b.id : gap;
}

export function logLines(comments: readonly TrackerComment[], now: number): readonly LogLine[] {
  return comments
    .filter((comment) => Date.parse(comment.updatedAt) >= now - TEAM_WINDOW_MS)
    .filter((comment) => isTeamLine(firstLineOf(comment)))
    .toSorted(byAge)
    .map((comment) => ({
      at: comment.createdAt,
      author: comment.author,
      line: firstLineOf(comment),
    }));
}

export function leaseLines(lines: readonly LogLine[]): readonly LogLine[] {
  return lines.filter((line) => line.line.startsWith(`${JOB_LEASE_WORD} `));
}

export function teamStateOf(input: Omit<TeamState, 'version'>): TeamState {
  return { version: 1, ...input };
}

function problem(field: string, message: string): ResultInvalid {
  return new ResultInvalid({ message: `${field}: ${message}`, problems: [field] });
}

export function parseJobResult(text: string, runID: string): OpResult<JobResult, ResultInvalid> {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok') return err(problem('result', 'the file is not JSON'));
  const { value } = parsed;
  const found = jobResultProblems(value);
  const [first] = found;
  if (first !== undefined) {
    return err(new ResultInvalid({ message: `result: ${first}`, problems: found }));
  }
  if (!isJobResult(value)) return err(problem('result', 'the file is not a job result'));
  if (value.runId !== runID) return err(problem('runId', `expected ${runID}`));
  if (value.summary.length < 1 || value.summary.length > SUMMARY_MAX) {
    return err(problem('summary', `needs 1 to ${String(SUMMARY_MAX)} characters`));
  }
  if (value.note !== NO_NOTE && !value.note.startsWith('https://')) {
    return err(problem('note', `needs ${NO_NOTE} or an https:// address`));
  }
  return ok(value);
}

function isJobResult(value: unknown): value is JobResult {
  return jobResultProblems(value).length === 0;
}

export function runReport(exec: Exec, command: Command, cwd: string): Op<ReportOut> {
  return op('job-report')(async (ctx): Promise<ReportOut> => {
    const [head, ...rest] = command;
    if (head === undefined) return { ok: false, error: 'no command' };
    const ran = await ctx.use(
      tried(exec({ command: head, args: rest, cwd, timeout: REPORT_LIMIT_MS })),
    );
    if (!ran.ok) return { ok: false, error: ran.error.reason };
    if (ran.value.code !== 0) {
      const why = ran.value.stderr.split('\n')[0] ?? '';
      return { ok: false, error: `exit ${String(ran.value.code)}: ${why}` };
    }
    const parsed = parseJson(ran.value.stdout);
    return { ok: true, text: ran.value.stdout, json: parsed.kind === 'ok' ? parsed.value : null };
  });
}

function readLog(
  ports: JobOrderPorts,
  issue: number,
  now: number,
): Op<readonly LogLine[] | undefined> {
  return op('job-read-log')(async (ctx) => {
    const since = isoOf(now - TEAM_WINDOW_MS);
    const read = await ctx.use(tried(ports.tracker.comments(issue, since)));
    if (read.ok) return logLines(read.value, now);
    ports.log.event({ event: 'team-state-partial', detail: { why: read.error.message } });
    return undefined;
  });
}

const NO_INTAKE: IntakeOutcome = Object.freeze({ mention: 'none', idle: false, takenCount: 0 });
const TAKE_LIMIT_MS = LEASE_MS / 3;
const NO_POLICY: IntakePolicy = Object.freeze({ runnerTakes: false, skipIdlePass: false });

function finishIntake(
  ports: JobOrderPorts,
  read: Extract<IntakeRead, { readonly kind: 'file' }>,
): Op<{ readonly file: IntakeFile; readonly idle: boolean }> {
  return op('job-intake-take')(async (ctx) => {
    const policy = ports.config.intake ?? NO_POLICY;
    if (!policy.runnerTakes) return { file: read.file, idle: false };
    const start = ports.clock.now();
    const take = await ctx.use(
      takeIntake(
        { tracker: ports.tracker, log: ports.log },
        {
          pool: read.pool,
          room: read.file.room ?? NO_LIMIT,
          mayGoOn: () => ports.clock.now() - start < TAKE_LIMIT_MS,
          batch: policy.batch ?? 0,
        },
      ),
    );
    const file = applyTake(read.file, take);
    const idle =
      policy.skipIdlePass && file.deferred.length === 0 && file.unprioritized.length === 0;
    return { file, idle };
  });
}

function intakeInput(ports: JobOrderPorts, input: JobOrderInput): Op<IntakeOutcome, StateError> {
  return op<{ errors: StateError }>('job-intake-input')(async (ctx): Promise<IntakeOutcome> => {
    if (input.job !== 'triage') return NO_INTAKE;
    const read =
      ports.intake === undefined
        ? ({ kind: 'missing', why: 'no board source' } as const)
        : await ctx.use(
            readIntake(ports.intake, { now: ports.clock.now(), state: ports.state.get() }),
          );
    if (read.kind === 'missing') {
      logMissing(ports.log, read.why);
      return { mention: 'missing', idle: false, takenCount: 0 };
    }
    const done = await ctx.use(finishIntake(ports, read));
    await ctx.use(
      ports.files.runs.write(
        input.runDir,
        INTAKE_FILE,
        JSON.stringify(done.file, null, JSON_INDENT),
      ),
    );
    return { mention: 'file', idle: done.idle, takenCount: done.file.taken.length };
  });
}

export function writeJobOrder(
  ports: JobOrderPorts,
  input: JobOrderInput & { readonly logIssue: number },
): Op<WrittenOrder, StateError> {
  return op<{ errors: StateError }>('job-write-order')(async (ctx) => {
    const { config } = ports;
    const now = ports.clock.now();
    const [workers, otel] = await ctx.use(
      all(
        [
          runReport(ports.exec, config.workerReport, config.mainClone),
          runReport(ports.exec, config.otelReport, config.mainClone),
        ],
        { concurrency: REPORT_CONCURRENCY },
      ),
    );
    const events = eventsTail(
      await ctx.use(ports.files.readText(`${config.home}/${HOME_FILES.events}`)),
      EVENTS_TAIL,
    );
    const lines = (await ctx.use(readLog(ports, input.logIssue, now))) ?? [];
    const state = ports.state.get();
    const team = teamStateOf({
      at: isoOf(now),
      login: state.login,
      machine: state.machine,
      state,
      events,
      reports: {
        workers,
        otel,
      },
      sweepLog: { issue: input.logIssue, lines, leases: leaseLines(lines) },
    });
    await ctx.use(
      ports.files.runs.write(
        input.runDir,
        TEAM_STATE_FILE,
        JSON.stringify(team, null, JSON_INDENT),
      ),
    );
    const intake = await ctx.use(intakeInput(ports, input));
    await ctx.use(
      ports.files.runs.write(
        input.runDir,
        RUN_FILES.jobOrder,
        jobOrderText(input, config.hostRules, intake.mention),
      ),
    );
    return {
      orderFile: `${input.runDir}/${RUN_FILES.jobOrder}`,
      resultFile: `${input.runDir}/${RUN_FILES.result}`,
      idle: intake.idle,
      takenCount: intake.takenCount,
    };
  });
}

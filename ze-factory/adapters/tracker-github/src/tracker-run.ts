import { asResult, ok, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { makeDirectory, removePath, writeFile } from '@better-effect/tools-io';
import { afterSent, TrackerError } from '@better-effect/zf-model';
import type { ExecError, Command } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { classOf, retryAfterMsOf, statusOf } from './tracker-decode.ts';
import { BODY_FILE } from './gh-tools.ts';
import { EVERY_BUCKET, PAUSE_MAX_MS, isSecondary, isWriteLimit } from './rate-pause.ts';
import { newPause, resetWait } from './rate-pause.ts';
import type { RatePause } from './rate-pause.ts';
import { bucketOf, callBucketOf } from './gh-pace.ts';
import type { GhPace } from './gh-pace.ts';
import { createsContent } from './gh-creates.ts';
import type { WriteLane } from './write-lane.ts';
import type { GhRun, GhRunOptions } from './gh-tools.ts';
import { prepare, settleAnswer } from './gh-conditional.ts';
import type { Prepared, Settled } from './gh-conditional.ts';
import type { GhRate, GhThrottle } from './gh-answer.ts';
import { etagMemory } from './etag-memory.ts';
import { graphDataOf } from './graph-ids.ts';
import type { EtagMemory } from './etag-memory.ts';

export const MESSAGE_LIMIT = 300;
const LINE_LIMIT = 200;
const SEPARATOR = ': ';
export const WRITE_TRIES = 3;
export const WRITE_WAIT_MAX_MS = 180_000;
export const MAY_WRITE_WAIT_MAX_MS = 5000;
const PAUSED_TEXT = 'paused until the rate limit resets';
const LANE_TEXT = 'write lane: the writes wait for the write limit of the tracker';
const FIRST_ONLY_TEXT =
  'the last calls of the budget are kept for the beats and the writes until the reset';
const BUDGET_LOW_TEXT =
  'budget-low: a low-value read waits while the REST budget is below its reserve';

export interface RunnerInput {
  readonly command: Command;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly timeout: number;
  readonly conditional?: { readonly entries: number; readonly memory?: EtagMemory };
  readonly pace?: GhPace;
  readonly lane?: WriteLane;
  readonly pause?: RatePause;
}

function failure(
  program: string,
  args: readonly string[],
  detail: string,
  failed: Pick<TrackerError, 'class' | 'status' | 'retryAfterMs' | 'refused'>,
  write: boolean,
): TrackerError {
  const line = (detail.trim().split('\n')[0] ?? '').slice(0, LINE_LIMIT);
  const head = `${program} ${args.join(' ')}`.slice(
    0,
    MESSAGE_LIMIT - line.length - SEPARATOR.length,
  );
  const text = `${head}${SEPARATOR}${line}`;
  return new TrackerError({
    message: text,
    class: failed.class,
    status: failed.status,
    write,
    ...(failed.retryAfterMs === undefined ? {} : { retryAfterMs: failed.retryAfterMs }),
    ...(failed.refused === undefined ? {} : { refused: failed.refused }),
  });
}

function bodyPath(folder: string, random: number, now: number): string {
  return `${folder}/${now.toString(36)}-${Math.floor(random * 2 ** 32).toString(36)}.md`;
}

function substitute(args: readonly string[], file: string | undefined): readonly string[] {
  return file === undefined ? args : args.map((arg) => arg.replaceAll(BODY_FILE, file));
}

type SettledResult = Exclude<
  Result<ExecOutput, ExecError>,
  { readonly kind: 'defect' | 'aborted' }
>;

interface Found {
  readonly class: TrackerError['class'];
  readonly status: number | undefined;
  readonly retryAfterMs: number | undefined;
}

const FORBIDDEN = 403;
const REFUSED_FIRST = 400;

type Outcome =
  | { readonly kind: 'done'; readonly stdout: string }
  | {
      readonly kind: 'failed';
      readonly found: Found;
      readonly detail: string;
      readonly text: string;
    };

function headStatusOf(throttle: GhThrottle | undefined): number | undefined {
  return throttle !== undefined && throttle.status >= REFUSED_FIRST ? throttle.status : undefined;
}

function outcomeOf(
  result: SettledResult,
  write: boolean,
  now: number,
  throttle?: GhThrottle,
): Outcome {
  if (result.kind === 'failure') {
    const text = result.error.message;
    const found = {
      class: classOf(result.error, write),
      status: undefined,
      retryAfterMs: retryAfterMsOf(text, now),
    };
    return { kind: 'failed', found, detail: text, text };
  }
  const output = result.value;
  if (output.code === 0) return { kind: 'done', stdout: output.stdout };
  const text = `${output.stderr}\n${output.stdout}`;
  const status = headStatusOf(throttle);
  const found = {
    class: classOf(output, write, status),
    status: status ?? statusOf(text),
    retryAfterMs: throttle?.retryAfterMs ?? retryAfterMsOf(text, now),
  };
  return {
    kind: 'failed',
    found,
    detail: output.stderr === '' ? output.stdout : output.stderr,
    text,
  };
}

function unsentError(gate: Gate, turn: Turn, detail: string): TrackerError {
  turn.notSent();
  const { input, args, options } = gate;
  const found = { class: 'unrecognized', status: undefined, refused: 'local' } as const;
  return failure(input.command[0] ?? '', args, detail, found, options.write);
}

function spawned(
  gate: Gate,
  memory: EtagMemory | undefined,
  turn: Turn,
): Op<Settled | Outcome, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-spawn')(async (ctx) => {
    const { input, args, options } = gate;
    const [program = '', ...fixed] = input.command;
    const file =
      options.body === undefined ? undefined : bodyPath(input.bodyFolder, ctx.random(), ctx.now());
    const blocked =
      file === undefined || options.body === undefined
        ? undefined
        : prepared(input.bodyFolder, file, options.body);
    if (blocked !== undefined) return ctx.fail(unsentError(gate, turn, blocked));
    const call: Prepared = prepare(args, options, memory);
    try {
      const result = await ctx.use(
        asResult(
          input.exec({
            command: program,
            args: [...fixed, ...substitute(call.args, file)],
            timeout: input.timeout,
          }),
        ),
      );
      const done = settled(result);
      if (done.kind === 'failure') {
        if (done.error.reason === 'not-installed') {
          return ctx.fail(unsentError(gate, turn, done.error.message));
        }
        return outcomeOf(done, options.write, ctx.now());
      }
      return settleAnswer(call, done.value, memory);
    } finally {
      cleanUp(file);
    }
  });
}

function cleanUp(file: string | undefined): void {
  if (file !== undefined) removePath(file);
}

interface Heads {
  readonly throttle?: GhThrottle | undefined;
  readonly rate?: GhRate | undefined;
}

function outcomeAndHeads(
  answer: Exclude<Settled, { readonly kind: 'hit' }> | Outcome,
  write: boolean,
  now: number,
): { readonly outcome: Outcome; readonly heads: Heads } {
  if (answer.kind !== 'answer') return { outcome: answer, heads: {} };
  const { throttle, rate } = answer;
  const outcome = outcomeOf(ok(answer.output), write, now, throttle);
  return { outcome: throttledOf(outcome, throttle), heads: { throttle, rate } };
}

function throttledOf(outcome: Outcome, throttle: GhThrottle | undefined): Outcome {
  const limited = throttle?.retryAfterMs !== undefined || throttle?.remaining === 0;
  if (outcome.kind !== 'failed' || !limited) return outcome;
  const { found } = outcome;
  if (found.class !== 'permission-denied' || found.status !== FORBIDDEN) return outcome;
  return { ...outcome, found: { ...found, class: 'rate-limited' } };
}

function resetHint(rate: GhRate | undefined, now: number): number | undefined {
  if (rate?.remaining !== 0) return undefined;
  const wait = rate.resetAt - now;
  return wait > 0 ? wait : undefined;
}

interface Gate {
  readonly input: RunnerInput;
  readonly pause: RatePause;
  readonly args: readonly string[];
  readonly options: GhRunOptions;
}

function unsentLimit(
  gate: Gate,
  text: string,
  refused: 'budget-low' | 'lane' | 'paused',
  waitMs?: number,
): TrackerError {
  const found = {
    class: 'rate-limited',
    status: undefined,
    retryAfterMs: waitMs,
    refused,
  } as const;
  return failure(gate.input.command[0] ?? '', gate.args, text, found, gate.options.write);
}

function blockedNow(gate: Gate, now: number): TrackerError | undefined {
  const { input, args, options } = gate;
  const waiting = gate.pause.remaining(now, callBucketOf(args));
  if (waiting > 0) return unsentLimit(gate, PAUSED_TEXT, 'paused', waiting);
  const priority = options.priority ?? (options.write ? 'first' : 'must');
  if (input.pace?.refuses(priority, args, now) === true) {
    return unsentLimit(gate, BUDGET_LOW_TEXT, 'budget-low');
  }
  const kept = input.pace?.keptFor(priority, args, now);
  return kept === undefined ? undefined : unsentLimit(gate, FIRST_ONLY_TEXT, 'budget-low', kept);
}

function partialOf(answer: Settled | Outcome, options: GhRunOptions): string | undefined {
  if (options.partial !== true || answer.kind !== 'answer') return undefined;
  const { stdout } = answer.output;
  return graphDataOf(stdout) === undefined ? undefined : stdout;
}

function observed(
  pace: GhPace | undefined,
  answer: Settled | Outcome,
  now: number,
  args: readonly string[],
): void {
  const rate = answer.kind === 'hit' || answer.kind === 'answer' ? answer.rate : undefined;
  if (rate !== undefined) pace?.observe(rate, now, args);
}

interface Turn {
  readonly kind: 'go';
  readonly notSent: () => void;
}
type Admitted = Turn | { readonly kind: 'blocked'; readonly error: TrackerError };

const FREE: Turn = Object.freeze({ kind: 'go', notSent: () => undefined });

function admitted(gate: Gate, deadline: number): Op<Admitted> {
  return op('tracker-admitted')(async (ctx) => {
    const { input, args, options } = gate;
    if (!options.write || input.lane === undefined) {
      const error = blockedNow(gate, ctx.now());
      return error === undefined ? FREE : { kind: 'blocked', error };
    }
    const turn = await ctx.use(
      input.lane.enter({
        creates: createsContent(args),
        createsAfter: options.createsAfter ?? 0,
        maxWaitMs: Math.max(deadline - ctx.now(), 0),
        stops: (now) => blockedNow(gate, now),
      }),
    );
    if (turn.kind === 'go') return turn;
    if (turn.kind === 'stopped') return { kind: 'blocked', error: turn.by };
    return { kind: 'blocked', error: unsentLimit(gate, LANE_TEXT, 'lane', turn.waitMs) };
  });
}

type Tried =
  | { readonly kind: 'done'; readonly stdout: string }
  | { readonly kind: 'failed'; readonly error: TrackerError; readonly held: boolean };

type FailedOutcome = Extract<Outcome, { readonly kind: 'failed' }>;

function limitedWait(
  gate: Gate,
  outcome: FailedOutcome,
  heads: Heads,
): Op<{ readonly wait: number; readonly held: boolean }> {
  return op('tracker-limited')(async (ctx) => {
    const { input, args, options, pause } = gate;
    const { retryAfterMs, status } = outcome.found;
    if (input.lane !== undefined && options.write) {
      if (isWriteLimit(outcome.text, status, heads.throttle)) {
        const cut = retryAfterMs === undefined ? undefined : Math.min(retryAfterMs, PAUSE_MAX_MS);
        return { wait: input.lane.hold(ctx.now(), cut), held: true };
      }
    }
    const named = retryAfterMs ?? resetHint(heads.rate, ctx.now());
    const bucket = bucketOf(heads.rate, args);
    const wait = await ctx.use(resetWait(input, { text: outcome.text, named, bucket }));
    const every = retryAfterMs !== undefined || isSecondary(outcome.text);
    pause.extend(ctx.now() + wait, every ? EVERY_BUCKET : bucket);
    return { wait, held: false };
  });
}

function onceTried(
  gate: Gate,
  memory: EtagMemory | undefined,
  turn: Turn,
): Op<Tried, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-once')(async (ctx) => {
    const { input, args, options } = gate;
    const answer = await ctx.use(spawned(gate, memory, turn));
    observed(input.pace, answer, ctx.now(), args);
    if (answer.kind === 'hit') return { kind: 'done', stdout: answer.body };
    const partial = partialOf(answer, options);
    if (partial !== undefined) return { kind: 'done', stdout: partial };
    const { outcome, heads } = outcomeAndHeads(answer, options.write, ctx.now());
    if (outcome.kind === 'done') return outcome;
    const [program = ''] = input.command;
    const { found, detail } = outcome;
    if (found.class !== 'rate-limited') {
      const error = failure(program, args, detail, found, options.write);
      return { kind: 'failed', error, held: false };
    }
    const { wait, held } = await ctx.use(limitedWait(gate, outcome, heads));
    const limited = { ...found, retryAfterMs: wait };
    return { kind: 'failed', error: failure(program, args, detail, limited, options.write), held };
  });
}

function sentInTurn(
  gate: Gate,
  memory: EtagMemory | undefined,
  deadline: number,
): Op<Tried, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-in-turn')(async (ctx) => {
    const turn = await ctx.use(admitted(gate, deadline));
    return turn.kind === 'blocked' ? ctx.fail(turn.error) : ctx.use(onceTried(gate, memory, turn));
  });
}

export function runnerOf(input: RunnerInput): GhRun {
  const pause = input.pause ?? newPause();
  const entries = input.conditional?.entries;
  const memory =
    input.conditional?.memory ?? (entries === undefined ? undefined : etagMemory(entries));
  return (args, options) =>
    op<{ errors: TrackerError }>('tracker-call')(async (ctx) => {
      const gate: Gate = { input, pause, args, options };
      const longest = options.priority === 'may' ? MAY_WRITE_WAIT_MAX_MS : WRITE_WAIT_MAX_MS;
      const deadline = ctx.now() + longest;
      for (let tries = 1; ; tries += 1) {
        const once = sentInTurn(gate, memory, deadline);
        const tried = await ctx.use(tries > 1 ? afterSent(once) : once);
        if (tried.kind === 'done') {
          if (options.write) input.lane?.passed(ctx.now());
          return tried.stdout;
        }
        if (!tried.held || tries >= WRITE_TRIES) return ctx.fail(tried.error);
      }
    });
}

function settled(result: Result<ExecOutput, ExecError>): SettledResult {
  if (result.kind === 'defect') return panic(result.defect);
  if (result.kind === 'aborted') return panic(result.reason);
  return result;
}

function prepared(folder: string, file: string, body: string): string | undefined {
  const made = makeDirectory(folder);
  if (made.kind !== 'ok') return 'cannot make the body folder';
  const written = writeFile(file, body);
  return written.kind === 'ok' ? undefined : 'cannot write the body file';
}

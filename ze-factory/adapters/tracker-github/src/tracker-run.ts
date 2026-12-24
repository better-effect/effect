import { asResult, ok, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { makeDirectory, removePath, writeFile } from '@better-effect/tools-io';
import { TrackerError } from '@better-effect/zf-model';
import type { ExecError, Command } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { classOf, retryAfterMsOf, statusOf } from './tracker-decode.ts';
import { BODY_FILE } from './gh-tools.ts';
import { newPause, resetWait } from './rate-pause.ts';
import type { RatePause } from './rate-pause.ts';
import type { GhPace } from './gh-pace.ts';
import type { GhRun, GhRunOptions } from './gh-tools.ts';
import { prepare, settleAnswer } from './gh-conditional.ts';
import type { Prepared, Settled } from './gh-conditional.ts';
import type { GhRate } from './gh-answer.ts';
import { etagMemory } from './etag-memory.ts';
import { graphDataOf } from './graph-ids.ts';
import { purposeCountOf } from './gh-count.ts';
import type { GhPurposeCount } from './gh-count.ts';
import { ghPurposeOf } from './gh-kind.ts';
import type { GhPurpose } from './gh-kind.ts';
import type { EtagMemory } from './etag-memory.ts';

export const MESSAGE_LIMIT = 300;
const LINE_LIMIT = 200;
const SEPARATOR = ': ';
const PAUSED_TEXT = 'paused until the rate limit resets';
const BUDGET_LOW_TEXT = 'budget-low: a low-value read waits while the budget of its API is low';

export interface RunnerInput {
  readonly command: Command;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly timeout: number;
  readonly conditional?: { readonly entries: number; readonly memory?: EtagMemory };
  readonly pace?: GhPace;
}

function failure(
  program: string,
  args: readonly string[],
  detail: string,
  failed: Pick<TrackerError, 'class' | 'status' | 'retryAfterMs'>,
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

type Outcome =
  | { readonly kind: 'done'; readonly stdout: string }
  | {
      readonly kind: 'failed';
      readonly found: Found;
      readonly detail: string;
      readonly text: string;
    };

function outcomeOf(result: SettledResult, write: boolean, now: number, headed?: number): Outcome {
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
  const found = {
    class: classOf(output, write),
    status: statusOf(text),
    retryAfterMs: headed ?? retryAfterMsOf(text, now),
  };
  return {
    kind: 'failed',
    found,
    detail: output.stderr === '' ? output.stdout : output.stderr,
    text,
  };
}

function spawned(
  input: RunnerInput,
  memory: EtagMemory | undefined,
  args: readonly string[],
  options: GhRunOptions,
): Op<Settled | Outcome, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-spawn')(async (ctx) => {
    const [program = '', ...fixed] = input.command;
    const file =
      options.body === undefined ? undefined : bodyPath(input.bodyFolder, ctx.random(), ctx.now());
    const blocked =
      file === undefined || options.body === undefined
        ? undefined
        : prepared(input.bodyFolder, file, options.body);
    if (blocked !== undefined) {
      const found = { class: 'unrecognized', status: undefined } as const;
      return ctx.fail(failure(program, args, blocked, found, options.write));
    }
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
      if (done.kind === 'failure') return outcomeOf(done, options.write, ctx.now());
      return settleAnswer(call, done.value, memory);
    } finally {
      cleanUp(file);
    }
  });
}

function cleanUp(file: string | undefined): void {
  if (file !== undefined) removePath(file);
}

function outcomeAndRate(
  answer: Exclude<Settled, { readonly kind: 'hit' }> | Outcome,
  write: boolean,
  now: number,
): { readonly outcome: Outcome; readonly rate: GhRate | undefined } {
  if (answer.kind !== 'answer') return { outcome: answer, rate: undefined };
  return {
    outcome: outcomeOf(ok(answer.output), write, now, answer.retryAfterMs),
    rate: answer.rate,
  };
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
  readonly purpose: GhPurpose;
}

function blockedNow(gate: Gate, now: number): TrackerError | undefined {
  const { input, args, options, purpose } = gate;
  const [program = ''] = input.command;
  const waiting = gate.pause.remaining(now);
  if (waiting > 0) {
    const found = { class: 'rate-limited', status: undefined, retryAfterMs: waiting } as const;
    return failure(program, args, PAUSED_TEXT, found, options.write);
  }
  const call = { priority: options.priority ?? 'must', purpose, write: options.write };
  if (input.pace?.refuses(call, args, now) !== true) return undefined;
  const found = { class: 'rate-limited', status: undefined } as const;
  const { message } = failure(program, args, BUDGET_LOW_TEXT, found, options.write);
  return new TrackerError({ ...found, message, write: options.write, refused: 'budget-low' });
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

function admitted(
  gate: Gate,
  count: GhPurposeCount | undefined,
  now: number,
): TrackerError | undefined {
  const blocked = blockedNow(gate, now);
  if (blocked === undefined) count?.spawned(gate.purpose);
  else if (blocked.refused !== undefined) count?.refused(gate.purpose);
  return blocked;
}

function probing(input: RunnerInput, count: GhPurposeCount | undefined): RunnerInput {
  if (count === undefined) return input;
  return {
    ...input,
    exec: (made) => {
      count.spawned('probe');
      return input.exec(made);
    },
  };
}

export function runnerOf(input: RunnerInput): GhRun {
  const [program = ''] = input.command;
  const pause = newPause();
  const count = purposeCountOf(input.exec);
  const entries = input.conditional?.entries;
  const memory =
    input.conditional?.memory ?? (entries === undefined ? undefined : etagMemory(entries));
  return (args, options) =>
    op<{ errors: TrackerError }>('tracker-call')(async (ctx) => {
      const purpose = options.purpose ?? ghPurposeOf(args);
      const blocked = admitted({ input, pause, args, options, purpose }, count, ctx.now());
      if (blocked !== undefined) return ctx.fail(blocked);
      const answer = await ctx.use(spawned(input, memory, args, options));
      observed(input.pace, answer, ctx.now(), args);
      if (answer.kind === 'hit') return answer.body;
      const partial = partialOf(answer, options);
      if (partial !== undefined) return partial;
      const { outcome, rate } = outcomeAndRate(answer, options.write, ctx.now());
      if (outcome.kind === 'done') return outcome.stdout;
      const { found } = outcome;
      if (found.class !== 'rate-limited') {
        return ctx.fail(failure(program, args, outcome.detail, found, options.write));
      }
      const named = found.retryAfterMs ?? resetHint(rate, ctx.now());
      const wait = await ctx.use(resetWait(probing(input, count), outcome.text, named));
      pause.extend(ctx.now() + wait);
      const limited = { ...found, retryAfterMs: wait };
      return ctx.fail(failure(program, args, outcome.detail, limited, options.write));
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

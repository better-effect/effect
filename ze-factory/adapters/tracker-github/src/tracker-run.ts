import { asResult, op, panic } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { makeDirectory, removePath, writeFile } from '@better-effect/tools-io';
import { TrackerError } from '@better-effect/zf-model';
import type { ExecError, Command } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { classOf, retryAfterMsOf, statusOf } from './tracker-decode.ts';
import { BODY_FILE } from './gh-tools.ts';
import { newPause, resetWait } from './rate-pause.ts';
import type { GhRun } from './gh-tools.ts';

export const MESSAGE_LIMIT = 300;
const LINE_LIMIT = 200;
const SEPARATOR = ': ';
const PAUSED_TEXT = 'paused until the rate limit resets';

export interface RunnerInput {
  readonly command: Command;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly timeout: number;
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

function outcomeOf(
  result: Exclude<Result<ExecOutput, ExecError>, { readonly kind: 'defect' | 'aborted' }>,
  write: boolean,
  now: number,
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
  const found = {
    class: classOf(output, write),
    status: statusOf(text),
    retryAfterMs: retryAfterMsOf(text, now),
  };
  return {
    kind: 'failed',
    found,
    detail: output.stderr === '' ? output.stdout : output.stderr,
    text,
  };
}

export function runnerOf(input: RunnerInput): GhRun {
  const [program = '', ...fixed] = input.command;
  const pause = newPause();
  return (args, options) =>
    op<{ errors: TrackerError }>('tracker-call')(async (ctx) => {
      const waiting = pause.remaining(ctx.now());
      if (waiting > 0) {
        const found = { class: 'rate-limited', status: undefined, retryAfterMs: waiting } as const;
        return ctx.fail(failure(program, args, PAUSED_TEXT, found, options.write));
      }
      const file =
        options.body === undefined
          ? undefined
          : bodyPath(input.bodyFolder, ctx.random(), ctx.now());
      const blocked =
        file === undefined || options.body === undefined
          ? undefined
          : prepared(input.bodyFolder, file, options.body);
      if (blocked !== undefined) {
        return ctx.fail(
          failure(
            program,
            args,
            blocked,
            { class: 'unrecognized', status: undefined },
            options.write,
          ),
        );
      }
      try {
        const result = await ctx.use(
          asResult(
            input.exec({
              command: program,
              args: [...fixed, ...substitute(args, file)],
              timeout: input.timeout,
            }),
          ),
        );
        const outcome = outcomeOf(settled(result), options.write, ctx.now());
        if (outcome.kind === 'done') return outcome.stdout;
        const { found } = outcome;
        if (found.class !== 'rate-limited') {
          return ctx.fail(failure(program, args, outcome.detail, found, options.write));
        }
        const wait = await ctx.use(resetWait(input, outcome.text, found.retryAfterMs));
        pause.extend(ctx.now() + wait);
        const limited = { ...found, retryAfterMs: wait };
        return ctx.fail(failure(program, args, outcome.detail, limited, options.write));
      } finally {
        if (file !== undefined) removePath(file);
      }
    });
}

function settled(
  result: Result<ExecOutput, ExecError>,
): Exclude<Result<ExecOutput, ExecError>, { readonly kind: 'defect' | 'aborted' }> {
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

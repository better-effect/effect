import { asResult, op, panic } from '@better-effect/kernel';
import type { Err, Result } from '@better-effect/kernel';
import { makeDirectory, removePath, writeFile } from '@better-effect/tools-io';
import { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import type { Command } from '@better-effect/zf-model/internal/model.ts';
import type { Exec, ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';
import { classOf, statusOf } from './tracker-decode.ts';
import { BODY_FILE } from './tracker-writes.ts';
import type { GhRun } from './tracker-writes.ts';

export const MESSAGE_LIMIT = 300;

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
  failed: Pick<TrackerError, 'class' | 'status'>,
  write: boolean,
): TrackerError {
  const line = detail.trim().split('\n')[0] ?? '';
  const text = `${program} ${args.join(' ')}: ${line}`.slice(0, MESSAGE_LIMIT);
  return new TrackerError({ message: text, class: failed.class, status: failed.status, write });
}

function bodyPath(folder: string, random: number, now: number): string {
  return `${folder}/${now.toString(36)}-${Math.floor(random * 2 ** 32).toString(36)}.md`;
}

function substitute(args: readonly string[], file: string | undefined): readonly string[] {
  return file === undefined ? args : args.map((arg) => arg.replaceAll(BODY_FILE, file));
}

export function runnerOf(input: RunnerInput): GhRun {
  const [program = '', ...fixed] = input.command;
  return (args, options) =>
    op<{ errors: TrackerError }>('tracker-call')(async (ctx) => {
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
        if (result.kind === 'failure') {
          const found = { class: classOf(result.error, options.write), status: undefined };
          return ctx.fail(failure(program, args, result.error.message, found, options.write));
        }
        const output = settled(result);
        if (output.code === 0) return output.stdout;
        const found = {
          class: classOf(output, options.write),
          status: statusOf(`${output.stderr}\n${output.stdout}`),
        };
        return ctx.fail(
          failure(
            program,
            args,
            output.stderr === '' ? output.stdout : output.stderr,
            found,
            options.write,
          ),
        );
      } finally {
        if (file !== undefined) removePath(file);
      }
    });
}

function settled(result: Exclude<Result<ExecOutput, ExecError>, Err<ExecError>>): ExecOutput {
  if (result.kind === 'defect') return panic(result.defect);
  if (result.kind === 'aborted') return panic(result.reason);
  return result.value;
}

function prepared(folder: string, file: string, body: string): string | undefined {
  const made = makeDirectory(folder);
  if (made.kind !== 'ok') return 'cannot make the body folder';
  const written = writeFile(file, body);
  return written.kind === 'ok' ? undefined : 'cannot write the body file';
}

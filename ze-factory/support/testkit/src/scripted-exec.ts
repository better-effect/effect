import { op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';

export interface ScriptedExec extends Exec {
  readonly calls: ExecInput[];
}

export interface ScriptedHooks {
  readonly onCall?: (input: ExecInput, index: number) => void;
  readonly errors?: Readonly<Record<string, readonly ExecError['reason'][]>>;
  readonly stdout?: Readonly<Record<string, string>>;
}

export function scriptedExec(
  codes: Readonly<Record<string, readonly number[]>> = {},
  hooks: ScriptedHooks = {},
): ScriptedExec {
  const calls: ExecInput[] = [];
  const left = new Map<string, number[]>(
    Object.entries(codes).map(([key, list]) => [key, [...list]]),
  );
  const failures = new Map<string, ExecError['reason'][]>(
    Object.entries(hooks.errors ?? {}).map(([key, list]) => [key, [...list]]),
  );
  const run: Exec = (input) =>
    op<{ errors: ExecError }>('scripted-exec')(async (ctx) => {
      const key = [input.command, ...input.args].join(' ');
      calls.push(input);
      hooks.onCall?.(input, calls.length - 1);
      const reason = failures.get(key)?.shift();
      if (reason !== undefined) {
        return ctx.fail(
          new ExecError({ message: `fake ${reason}: ${key}`, command: [input.command], reason }),
        );
      }
      const code = left.get(key)?.shift() ?? 0;
      const output: ExecOutput = { code, stdout: hooks.stdout?.[key] ?? '', stderr: '' };
      return Promise.resolve(output);
    });
  return Object.assign(run, { calls });
}

export interface Answer {
  readonly code?: number;
  readonly stdout?: string;
  readonly error?: ExecError['reason'];
}

export function answeringExec(answer: Answer): ScriptedExec {
  const calls: ExecInput[] = [];
  const run: Exec = (input) =>
    op<{ errors: ExecError }>('answering-exec')(async (ctx) => {
      calls.push(input);
      if (answer.error !== undefined) {
        return ctx.fail(
          new ExecError({
            message: `fake ${answer.error}`,
            command: [input.command],
            reason: answer.error,
          }),
        );
      }
      const output: ExecOutput = {
        code: answer.code ?? 0,
        stdout: answer.stdout ?? '',
        stderr: '',
      };
      return Promise.resolve(output);
    });
  return Object.assign(run, { calls });
}

export interface Stopper {
  readonly signal: { readonly aborted: boolean };
  readonly abort: () => void;
}

export function stopper(): Stopper {
  const state = { aborted: false };
  return {
    signal: state,
    abort: () => {
      state.aborted = true;
    },
  };
}

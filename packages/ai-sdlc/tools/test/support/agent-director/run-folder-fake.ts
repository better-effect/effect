import { err, ok, op } from '@better-effect/kernel';
import type { Op, OpResult } from '@better-effect/kernel';
import { ExecError, StateError } from '../../../agent-director/src/errors.ts';
import type { Exec, ExecInput, ExecOutput } from '../../../agent-director/src/ports.ts';
import type { RunFiles } from '../../../agent-director/src/run-files.ts';

export function settled<A, E>(result: OpResult<A, E>): Op<A, E> {
  return async (): Promise<OpResult<A, E>> => Promise.resolve(result);
}

export function recorded(): Op<void, StateError> {
  return settled(ok(undefined));
}

export interface MemoryFolder extends RunFiles {
  readonly texts: Map<string, string>;
  readonly times: Map<string, number>;
  readonly calls: string[];
  failNext: (method: keyof RunFiles) => void;
}

function fault(method: string, path: string): StateError {
  return new StateError({
    message: `fake ${method} failed: ${path}`,
    file: path,
    problems: [method],
  });
}

export function memoryFolder(seed: Readonly<Record<string, string>> = {}): MemoryFolder {
  const texts = new Map<string, string>(Object.entries(seed));
  const times = new Map<string, number>();
  const calls: string[] = [];
  const planned = new Set<string>();
  let tick = 0;
  const touch = (path: string): void => {
    tick += 1;
    times.set(path, tick);
  };
  const act =
    <A>(method: keyof RunFiles, path: string, run: () => A): Op<A, StateError> =>
    async (): Promise<OpResult<A, StateError>> => {
      calls.push(`${method} ${path}`);
      if (planned.delete(method)) return Promise.resolve(err(fault(method, path)));
      return Promise.resolve(ok(run()));
    };
  const under = (dir: string): string[] =>
    [...texts.keys()].filter((key) => key.startsWith(`${dir}/`));
  return {
    texts,
    times,
    calls,
    failNext: (method) => {
      planned.add(method);
    },
    list: (dir) =>
      act('list', dir, () => [
        ...new Set(under(dir).map((key) => key.slice(dir.length + 1).split('/')[0] ?? '')),
      ]),
    exists: (path) => act('exists', path, () => texts.has(path) || under(path).length > 0),
    readText: (path) => act('readText', path, () => texts.get(path)),
    writeText: (path, text) =>
      act('writeText', path, () => {
        texts.set(path, text);
        touch(path);
      }),
    appendText: (path, text) =>
      act('appendText', path, () => {
        texts.set(path, `${texts.get(path) ?? ''}${text}`);
        touch(path);
      }),
    remove: (path) =>
      act('remove', path, () => {
        texts.delete(path);
        for (const key of under(path)) texts.delete(key);
      }),
    rename: (from, to) =>
      act('rename', from, () => {
        const text = texts.get(from);
        if (text === undefined) return;
        texts.delete(from);
        texts.set(to, text);
        touch(to);
      }),
    newestChange: (dir) =>
      act('newestChange', dir, () => {
        const stamps = under(dir).map((key) => times.get(key) ?? 0);
        return stamps.length === 0 ? undefined : Math.max(...stamps);
      }),
  };
}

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

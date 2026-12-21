import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';

export interface Sent {
  readonly command: string;
  readonly args: readonly string[];
  readonly stdin: string;
  readonly timeout: number;
  readonly method: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export type Scripted =
  | { readonly kind: 'result'; readonly result: unknown }
  | { readonly kind: 'rpc-error'; readonly code: string; readonly message?: string }
  | {
      readonly kind: 'raw';
      readonly stdout: string;
      readonly stderr?: string;
      readonly code?: number;
    }
  | { readonly kind: 'exec-error'; readonly reason: 'not-installed' | 'timeout' | 'failed' };

export interface ScriptedCore {
  readonly exec: Exec;
  readonly sent: Sent[];
  readonly methods: () => readonly string[];
}

export const result = (value: unknown): Scripted => ({ kind: 'result', result: value });
export const rpcError = (code: string, message = code): Scripted => ({
  kind: 'rpc-error',
  code,
  message,
});

function parsedLine(input: ExecInput): Sent {
  const body: unknown = JSON.parse(input.stdin ?? '{}');
  return {
    command: input.command,
    args: input.args,
    stdin: input.stdin ?? '',
    timeout: input.timeout,
    method: propertyOf(body, 'method', isString) ?? '',
    params: propertyOf(body, 'params', isRecord) ?? {},
  };
}

function wire(answer: Scripted): { stdout: string; stderr: string; code: number } {
  switch (answer.kind) {
    case 'result':
      return {
        stdout: `${JSON.stringify({ id: 1, jsonrpc: '2.0', result: answer.result })}\n`,
        stderr: '',
        code: 0,
      };
    case 'rpc-error':
      return {
        stdout: `${JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message: answer.message ?? answer.code,
            data: { kind: answer.code },
          },
        })}\n`,
        stderr: '',
        code: 0,
      };
    case 'raw':
      return { stdout: answer.stdout, stderr: answer.stderr ?? '', code: answer.code ?? 0 };
    case 'exec-error':
      return { stdout: '', stderr: '', code: 0 };
    default:
      return answer satisfies never;
  }
}

function outcomeOf(input: ExecInput, answer: Scripted): OpResult<ExecOutput, ExecError> {
  if (answer.kind === 'exec-error') {
    return err(
      new ExecError({
        message: `${input.command} ${answer.reason}`,
        command: [input.command, ...input.args],
        reason: answer.reason,
      }),
    );
  }
  const out = wire(answer);
  return ok({ code: out.code, stdout: out.stdout, stderr: out.stderr });
}

export function scriptedCore(script: (sent: Sent) => Scripted): ScriptedCore {
  const sent: Sent[] = [];
  const exec: Exec = (input) => async () => {
    const line = parsedLine(input);
    sent.push(line);
    return Promise.resolve(outcomeOf(input, script(line)));
  };
  return { exec, sent, methods: () => sent.map((line) => line.method) };
}

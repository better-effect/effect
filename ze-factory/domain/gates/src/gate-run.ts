import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Command, Environment } from '@better-effect/zf-model';
import { GATE_LIMIT_MS } from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import type { GateDeps, GateInput, Step } from './gate-types.ts';

export interface Gate {
  readonly d: GateDeps;
  readonly i: GateInput;
  readonly env: Environment;
}
export interface Ran {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly log: string;
}

export function logOf(g: Gate, name: string): string {
  return path.join(g.i.runDir, 'logs', `gate-${String(g.i.round)}-${name}.log`);
}

export function followUp(gate: GateName, why: string, logs: readonly string[] = []): Step {
  return { kind: 'follow-up', gate, why, logs };
}

export function failed(cause: string): Step {
  return { kind: 'failed', cause };
}

export function runOf(
  g: Gate,
  name: string,
  command: Command,
  extra: Environment = {},
  cwd: string = g.i.worktree,
): Op<Ran> {
  return op('gate-command')(async (ctx) => {
    const [program = '', ...args] = command;
    const log = logOf(g, name);
    const result = await ctx.use(
      attempt(
        g.d.exec({
          command: program,
          args,
          cwd,
          env: { ...g.env, ...extra },
          timeout: GATE_LIMIT_MS,
          logFile: log,
        }),
      ),
    );
    if (result.kind !== 'ok') return { code: -1, stdout: '', stderr: result.error.message, log };
    const read = await ctx.use(attempt(g.d.readText(log)));
    const stdout =
      read.kind === 'ok' && read.value !== undefined ? read.value : result.value.stdout;
    return { ...result.value, stdout, log };
  });
}

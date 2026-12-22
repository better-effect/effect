import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Command, Environment, ExecError } from '@better-effect/zf-model';
import { toolFault } from './gate-fault.ts';
import { GATE_LIMIT_MS } from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';
import type { GateDeps, GateInput, Step } from './gate-types.ts';

export interface Gate {
  readonly d: GateDeps;
  readonly i: GateInput;
  readonly env: Environment;
}
export interface ExecFault {
  readonly reason: ExecError['reason'];
  readonly message: string;
}
export interface Ran {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly log: string;
  readonly fault: ExecFault | undefined;
}

export function logOf(g: Gate, name: string): string {
  return path.join(g.i.runDir, 'logs', `gate-${String(g.i.round)}-${name}.log`);
}

export function followUp(gate: GateName, why: string, logs: readonly string[] = []): Step {
  return { kind: 'follow-up', gate, why, logs };
}

const USAGE_LINE: Readonly<Record<'clean-room' | 'red-scope', Readonly<RegExp>>> = Object.freeze({
  'clean-room': Object.freeze(
    /^(?:unknown option: |missing option: |missing value for |missing roots: ).*$/mu,
  ),
  'red-scope': Object.freeze(/^usage: node .*$/mu),
});
const VERDICT_LINE: Readonly<Record<'clean-room' | 'red-scope', Readonly<RegExp>>> = Object.freeze({
  'clean-room': Object.freeze(/^clean-room: \d+ shared lines$/mu),
  'red-scope': Object.freeze(/^(?:RED scope \(Q42, Q43\): files outside|red-scope: )/mu),
});

export function refusedStep(gate: 'clean-room' | 'red-scope', ran: Ran): Step | undefined {
  if (ran.code === 0 || VERDICT_LINE[gate].test(ran.stdout)) return undefined;
  const line = USAGE_LINE[gate].exec(ran.stdout)?.[0];
  return line === undefined
    ? undefined
    : toolFault(gate, `refused the command line of the agent-director (${line.trim()})`);
}

export function failed(cause: string): Step {
  return { kind: 'failed', cause };
}

export interface RunHow {
  readonly heavy: boolean;
  readonly gate?: string;
  readonly env?: Environment;
  readonly cwd?: string;
}

export function runOf(g: Gate, name: string, command: Command, how: RunHow): Op<Ran> {
  return op('gate-command')(async (ctx) => {
    const { heavy, gate = name, env = {}, cwd = g.i.worktree } = how;
    const [program = '', ...args] = command;
    const log = logOf(g, name);
    const cleared = await ctx.use(attempt(g.d.clearLog(log)));
    if (cleared.kind === 'failed') {
      const message = `the gate log cannot be cleared: ${cleared.error.message}`;
      return { code: -1, stdout: '', stderr: '', log, fault: { reason: 'failed', message } };
    }
    const result = await ctx.use(
      attempt(
        g.d.exec({
          command: program,
          args,
          cwd,
          env: { ...g.env, ...env },
          timeout: GATE_LIMIT_MS,
          logFile: log,
          heavy,
          gate,
        }),
      ),
    );
    if (result.kind !== 'ok') {
      const { reason, message } = result.error;
      return { code: -1, stdout: '', stderr: '', log, fault: { reason, message } };
    }
    const read = await ctx.use(attempt(g.d.readText(log)));
    const logged = read.kind === 'ok' ? (read.value ?? '') : '';
    const stdout =
      logged === ''
        ? [result.value.stdout, result.value.stderr].filter((part) => part !== '').join('\n')
        : logged;
    return { ...result.value, stdout, log, fault: undefined };
  });
}

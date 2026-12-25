import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Command, Environment, ExecError } from '@better-effect/zf-model';
import { APART_GATES } from './gate-lanes.ts';
import type { GateName } from './gate-parse.ts';
import type { GateDeps, GateInput, Step } from './gate-types.ts';
import type { TreeLock } from './gate-tree-lock.ts';

export interface RunSite {
  readonly d: GateDeps;
  readonly i: Pick<GateInput, 'runDir' | 'round' | 'worktree'>;
  readonly env: Environment;
  readonly ownEnv: Environment;
  readonly tree?: TreeLock;
}
export interface RoundFacts {
  mainFetched: boolean;
}
export interface Gate extends RunSite {
  readonly i: GateInput;
  readonly facts?: RoundFacts;
}
export const GATE_HANG_MS = 300_000;
const MINUTE_MS = 60_000;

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

export function logOf(g: RunSite, name: string): string {
  return path.join(g.i.runDir, 'logs', `gate-${String(g.i.round)}-${name}.log`);
}

export function followUp(
  gate: GateName,
  why: string,
  logs: readonly string[] = [],
  exit?: string,
): Step {
  return { kind: 'follow-up', gate, findings: [{ what: why, logs, exit }] };
}

export function failed(cause: string): Step {
  return { kind: 'failed', cause };
}

export interface RunHow {
  readonly heavy: boolean;
  readonly gate?: string;
  readonly queue?: string;
  readonly party?: string;
  readonly follows?: boolean;
  readonly env?: Environment;
  readonly cwd?: string;
}

interface RunNames {
  readonly gate: string;
  readonly queue: string;
  readonly party: string | undefined;
}

function namesOf(name: string, how: RunHow): RunNames {
  const { gate = name, queue = gate, party } = how;
  return { gate, queue, party };
}

function inTree<A, E>(g: RunSite, who: Pick<RunNames, 'gate' | 'party'>, work: Op<A, E>): Op<A, E> {
  return g.tree === undefined || APART_GATES.includes(who.gate)
    ? work
    : g.tree.run(work, who.party);
}

export function runOf(g: RunSite, name: string, command: Command, how: RunHow): Op<Ran> {
  return op('gate-command')(async (ctx) => {
    const { heavy, env = {}, cwd = g.i.worktree } = how;
    const { gate, queue, party } = namesOf(name, how);
    const [program = '', ...args] = command;
    const log = logOf(g, name);
    const times = g.d.times(gate);
    const cleared = await ctx.use(attempt(g.d.clearLog(log)));
    if (cleared.kind === 'failed') {
      const message = `the gate log cannot be cleared: ${cleared.error.message}`;
      return { code: -1, stdout: '', stderr: '', log, fault: { reason: 'failed', message } };
    }
    const work = attempt(
      g.d.exec({
        command: program,
        args,
        cwd,
        env: { ...g.env, ...env },
        ownEnv: { ...g.ownEnv, ...env },
        timeout: times.limitMinutes * MINUTE_MS,
        logFile: log,
        heavy,
        gate: queue,
        follows: how.follows === true,
        hang: { checkMs: times.hangMinutes * MINUTE_MS },
      }),
    );
    const result = await ctx.use(inTree(g, { gate, party }, work));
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

import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ChildEnd } from '@better-effect/zf-host-node';
import { CHILD_VARIABLE, EXIT } from '@better-effect/zf-model';
import type { Environment, EventName, JSONValue } from '@better-effect/zf-model';
import { LIVE_MAX_BACKOFF_MS } from './live-claims.ts';

export type Role = 'supervisor' | 'child' | 'direct';

export const FIRST_BACKOFF_MS = 5000;
export const MAX_BACKOFF_MS = 600_000;
export const UPDATE_WAIT_MS = 2000;
export const STABLE_MS = 1_800_000;
export const QUICK_MS = 60_000;

const DIRECT_FLAGS: readonly string[] = Object.freeze([
  '--help',
  '-h',
  '--stop',
  '--status',
  '--report',
  '--check-core',
  '--login',
  '--dry-run',
  '--dry-start',
]);

const FINAL_CODES: readonly number[] = Object.freeze([EXIT.ok, EXIT.interrupted]);
const FIRST_FINAL_CODES: readonly number[] = Object.freeze([
  EXIT.check,
  EXIT.usage,
  EXIT.declined,
  EXIT.locked,
]);

export function roleOf(env: Environment, argv: readonly string[]): Role {
  const direct = (word: string): boolean =>
    DIRECT_FLAGS.includes(word) || word.startsWith('--login=');
  if (argv.some(direct)) return 'direct';
  return env[CHILD_VARIABLE] === '1' ? 'child' : 'supervisor';
}

export function childArgs(args: readonly string[], restart: number): readonly string[] {
  return restart === 0 ? args : args.filter((word) => word !== '--setup');
}

export interface StepInput {
  readonly restart: number;
  readonly personStopped: boolean;
  readonly backoffMs: number;
  readonly claimsLive?: boolean;
  readonly stableMs?: number;
}

export type Step =
  | { readonly kind: 'end'; readonly code: number }
  | { readonly kind: 'restart'; readonly waitMs: number; readonly backoffMs: number };

function quickAgain(end: ChildEnd, input: StepInput): boolean {
  return input.restart > 0 && end.livedMs < QUICK_MS;
}

function endsHere(end: ChildEnd, input: StepInput): number | undefined {
  const { code } = end;
  if (input.personStopped) return code ?? EXIT.interrupted;
  if (code === null) return undefined;
  if (FINAL_CODES.includes(code)) return code;
  if (code === EXIT.check && input.claimsLive === true) return undefined;
  return input.restart === 0 && FIRST_FINAL_CODES.includes(code) ? code : undefined;
}

export function nextStep(end: ChildEnd, input: StepInput): Step {
  const final = endsHere(end, input);
  if (final !== undefined) return { kind: 'end', code: final };
  if (end.code === EXIT.selfUpdate && !quickAgain(end, input)) {
    return { kind: 'restart', waitMs: UPDATE_WAIT_MS, backoffMs: FIRST_BACKOFF_MS };
  }
  if (end.code === EXIT.resume) {
    return { kind: 'restart', waitMs: 0, backoffMs: FIRST_BACKOFF_MS };
  }
  const short = input.claimsLive === true || end.code === EXIT.outage;
  const longest = short ? LIVE_MAX_BACKOFF_MS : MAX_BACKOFF_MS;
  const grown = end.livedMs >= (input.stableMs ?? STABLE_MS) ? FIRST_BACKOFF_MS : input.backoffMs;
  const waitMs = Math.min(grown, longest);
  return { kind: 'restart', waitMs, backoffMs: Math.min(waitMs * 2, MAX_BACKOFF_MS) };
}

export interface SupervisorPlace {
  readonly restart: number;
  readonly last: ChildEnd | undefined;
}

export interface SupervisorPorts {
  readonly from?: SupervisorPlace;
  readonly renew?: (place: SupervisorPlace) => Op<number | undefined>;
  readonly stableMs?: () => Op<number>;
  readonly beforeStart?: (info: SupervisorPlace) => Op<void>;
  readonly start: (restart: number) => Op<ChildEnd>;
  readonly afterEnd?: (end: ChildEnd) => Op<void>;
  readonly claimsLive?: () => Op<boolean>;
  readonly sleep: (ms: number) => Op<void>;
  readonly personStopped: () => boolean;
  readonly event: (name: EventName, detail: Readonly<Record<string, JSONValue>>) => void;
}

function isFirstCheck(end: ChildEnd, restart: number): boolean {
  return restart === 0 && (end.code === EXIT.check || end.code === EXIT.outage);
}

function endedOf(ports: SupervisorPorts, end: ChildEnd): Op<boolean> {
  return op('supervise-ended')(async (ctx) => {
    if (ports.afterEnd !== undefined) await ctx.use(ports.afterEnd(end));
    if (ports.claimsLive === undefined || end.code === EXIT.ok) return false;
    return ctx.use(ports.claimsLive());
  });
}

function begun(ports: SupervisorPorts): SupervisorPlace {
  const { from } = ports;
  if (from === undefined) ports.event('supervisor-start', {});
  else ports.event('supervisor-renewed', { restart: from.restart });
  return from ?? { restart: 0, last: undefined };
}

function interrupted(ports: SupervisorPorts, restart: number): number {
  ports.event('supervisor-end', { code: EXIT.interrupted, signal: null, restart });
  return EXIT.interrupted;
}

function stepOf(ports: SupervisorPorts, end: ChildEnd, input: StepInput): Op<Step> {
  return op('supervise-step')(async (ctx) => {
    const stableMs = ports.stableMs === undefined ? STABLE_MS : await ctx.use(ports.stableMs());
    return nextStep(end, { ...input, stableMs });
  });
}

function renewed(
  ports: SupervisorPorts,
  end: ChildEnd,
  place: SupervisorPlace,
): Op<number | undefined> {
  return op('supervise-renewed')(async (ctx) => {
    const newCode = end.code === EXIT.selfUpdate || end.code === EXIT.resume;
    return newCode && ports.renew !== undefined ? ctx.use(ports.renew(place)) : undefined;
  });
}

export function supervise(ports: SupervisorPorts): Op<number> {
  return op('supervise')(async (ctx) => {
    let { restart, last } = begun(ports);
    let backoffMs = FIRST_BACKOFF_MS;
    for (;;) {
      if (ports.beforeStart !== undefined) {
        await ctx.use(ports.beforeStart({ restart, last }));
        if (ports.personStopped()) return interrupted(ports, restart);
      }
      const end = await ctx.use(ports.start(restart));
      const next = isFirstCheck(end, restart) ? restart : restart + 1;
      last = next === restart ? undefined : end;
      const claimsLive = await ctx.use(endedOf(ports, end));
      const personStopped = ports.personStopped();
      const step = await ctx.use(
        stepOf(ports, end, { restart, personStopped, backoffMs, claimsLive }),
      );
      if (step.kind === 'end') {
        ports.event('supervisor-end', { code: step.code, signal: end.signal, restart });
        return step.code;
      }
      ports.event('supervisor-restart', {
        restart: next,
        code: end.code,
        signal: end.signal,
        waitMs: step.waitMs,
        claimsLive,
      });
      await ctx.use(ports.sleep(step.waitMs));
      if (ports.personStopped()) return interrupted(ports, restart);
      const taken = await ctx.use(renewed(ports, end, { restart: next, last }));
      if (taken !== undefined) return taken;
      restart = next;
      backoffMs = step.backoffMs;
    }
  });
}

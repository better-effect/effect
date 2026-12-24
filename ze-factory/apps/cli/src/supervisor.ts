import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ChildEnd } from '@better-effect/zf-host-node';
import { CHILD_VARIABLE, EXIT } from '@better-effect/zf-model';
import type { Environment, JSONValue } from '@better-effect/zf-model';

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
  '--dry-run',
]);

const FINAL_CODES: readonly number[] = Object.freeze([EXIT.ok, EXIT.interrupted]);
const FIRST_FINAL_CODES: readonly number[] = Object.freeze([
  EXIT.check,
  EXIT.usage,
  EXIT.declined,
  EXIT.locked,
]);

export function roleOf(env: Environment, argv: readonly string[]): Role {
  if (argv.some((word) => DIRECT_FLAGS.includes(word))) return 'direct';
  return env[CHILD_VARIABLE] === '1' ? 'child' : 'supervisor';
}

export function childArgs(args: readonly string[], restart: number): readonly string[] {
  return restart === 0 ? args : args.filter((word) => word !== '--setup');
}

export interface StepInput {
  readonly restart: number;
  readonly personStopped: boolean;
  readonly backoffMs: number;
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
  return input.restart === 0 && FIRST_FINAL_CODES.includes(code) ? code : undefined;
}

export function nextStep(end: ChildEnd, input: StepInput): Step {
  const final = endsHere(end, input);
  if (final !== undefined) return { kind: 'end', code: final };
  if (end.code === EXIT.selfUpdate && !quickAgain(end, input)) {
    return { kind: 'restart', waitMs: UPDATE_WAIT_MS, backoffMs: FIRST_BACKOFF_MS };
  }
  const waitMs = end.livedMs >= STABLE_MS ? FIRST_BACKOFF_MS : input.backoffMs;
  return { kind: 'restart', waitMs, backoffMs: Math.min(waitMs * 2, MAX_BACKOFF_MS) };
}

export interface SupervisorPorts {
  readonly beforeStart?: (info: {
    readonly restart: number;
    readonly last: ChildEnd | undefined;
  }) => Op<string | undefined>;
  readonly start: (restart: number) => Op<ChildEnd>;
  readonly sleep: (ms: number) => Op<void>;
  readonly personStopped: () => boolean;
  readonly event: (name: string, detail: Readonly<Record<string, JSONValue>>) => void;
}

export function supervise(ports: SupervisorPorts): Op<number> {
  return op('supervise')(async (ctx) => {
    let restart = 0;
    let backoffMs = FIRST_BACKOFF_MS;
    let last: ChildEnd | undefined;
    for (;;) {
      const head =
        ports.beforeStart === undefined
          ? undefined
          : await ctx.use(ports.beforeStart({ restart, last }));
      const headDetail = head === undefined ? {} : { head };
      if (restart === 0) ports.event('supervisor-start', headDetail);
      else if (head !== undefined) ports.event('supervisor-restart-head', { restart, head });
      if (ports.beforeStart !== undefined) {
        if (ports.personStopped()) {
          ports.event('supervisor-end', { code: EXIT.interrupted, signal: null, restart });
          return EXIT.interrupted;
        }
      }
      const end = await ctx.use(ports.start(restart));
      last = end;
      const step = nextStep(end, { restart, personStopped: ports.personStopped(), backoffMs });
      if (step.kind === 'end') {
        ports.event('supervisor-end', { code: step.code, signal: end.signal, restart });
        return step.code;
      }
      ports.event('supervisor-restart', {
        restart: restart + 1,
        code: end.code,
        signal: end.signal,
        waitMs: step.waitMs,
      });
      await ctx.use(ports.sleep(step.waitMs));
      if (ports.personStopped()) {
        ports.event('supervisor-end', { code: EXIT.interrupted, signal: null, restart });
        return EXIT.interrupted;
      }
      restart += 1;
      backoffMs = step.backoffMs;
    }
  });
}

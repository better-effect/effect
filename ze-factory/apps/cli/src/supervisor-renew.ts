import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import type { ChildEnd } from '@better-effect/zf-host-node';
import {
  BAD_COMMIT_VARIABLE,
  DEFAULT_START,
  EXIT,
  HANDOVER_VARIABLE,
  RESTART_VARIABLE,
  withoutDenied,
} from '@better-effect/zf-model';
import type { Environment, StartConfig, StateError } from '@better-effect/zf-model';
import { missingTarget } from './process-targets.ts';
import type { ProcessTargets } from './process-targets.ts';
import type { ProcessStartError } from './process-manager.ts';
import type { Exec } from '@better-effect/zf-ports';
import { readSection } from './cli-config-sections.ts';
import { loadProblem } from './load-probe.ts';
import type { FailureEvent } from './start-failure.ts';
import { launchText } from './handover.ts';
import type { HealState } from './supervisor-heal.ts';
import type { SupervisorPlace } from './supervisor.ts';

const OWN_VARIABLES: readonly string[] = Object.freeze([
  BAD_COMMIT_VARIABLE,
  HANDOVER_VARIABLE,
  RESTART_VARIABLE,
]);
const NEVER_AGAIN: readonly number[] = Object.freeze([EXIT.ok, EXIT.locked, EXIT.interrupted]);

export function ownEnv(env: Environment): Record<string, string> {
  return Object.fromEntries(
    Object.entries(withoutDenied(env)).filter(
      (pair): pair is [string, string] =>
        typeof pair[1] === 'string' && !OWN_VARIABLES.includes(pair[0]),
    ),
  );
}

export function startsAgain(end: { readonly exit: number; readonly reason: string }): boolean {
  if (end.exit === EXIT.resume) return end.reason === 'self-update';
  return !NEVER_AGAIN.includes(end.exit);
}

export interface OrphanEnd {
  readonly exit: number;
  readonly reason: string;
  readonly livedMs: number;
  readonly start: StartConfig | undefined;
}

export interface OrphanWatch {
  readonly note: (end: OrphanEnd) => void;
  readonly end: () => ChildEnd | undefined;
}

export function orphanWatch(parentOf: () => number): OrphanWatch {
  const parent = parentOf();
  let last: ChildEnd | undefined;
  return {
    note: (end) => {
      const { renewSupervisor } = end.start ?? DEFAULT_START;
      if (parentOf() === parent || !renewSupervisor || !startsAgain(end)) return;
      last = { code: end.exit, signal: null, livedMs: end.livedMs };
    },
    end: () => last,
  };
}

export function settingsOf(input: {
  readonly config: string | undefined;
  readonly read: (file: string) => Op<string | undefined, StateError>;
}): () => Op<StartConfig> {
  return () =>
    op('supervisor-settings')(async (ctx) => {
      if (input.config === undefined) return DEFAULT_START;
      const text = await ctx.use(settle(input.read(input.config)));
      if (text.kind !== 'ok' || text.value === undefined) return DEFAULT_START;
      const parsed = parseJson(text.value);
      if (parsed.kind !== 'ok') return DEFAULT_START;
      const problems: string[] = [];
      const { start = DEFAULT_START } = readSection(parsed.value, 'start', problems);
      return problems.length === 0 ? start : DEFAULT_START;
    });
}

export interface RenewInput {
  readonly targets: ProcessTargets;
  readonly exec: Exec;
  readonly settings: () => Op<StartConfig>;
  readonly heal: HealState;
  readonly event: FailureEvent;
  readonly write: (text: string) => Op<unknown, StateError>;
  readonly attempt: string | undefined;
  readonly hasParent: () => boolean;
}

export function renewer(
  input: RenewInput,
): (place: SupervisorPlace, stopped: () => boolean) => Op<number | undefined, ProcessStartError> {
  return (place, stopped) =>
    op<{ errors: ProcessStartError }>('supervisor-renew')(async (ctx) => {
      const { renewSupervisor } = await ctx.use(input.settings());
      if (!renewSupervisor || !input.hasParent()) return undefined;
      if (stopped()) return EXIT.interrupted;
      const missing = missingTarget(input.targets);
      if (missing !== undefined) return ctx.fail(missing);
      const problem = await ctx.use(loadProblem(input.exec, input.targets.supervisor));
      if (stopped()) return EXIT.interrupted;
      if (problem !== undefined) {
        input.event('supervisor-renew-refused', { restart: place.restart, why: problem });
        return undefined;
      }
      return ctx.use(sendHandover(input, place, stopped));
    });
}

function sendHandover(
  input: RenewInput,
  place: SupervisorPlace,
  stopped: () => boolean,
): Op<number | undefined> {
  return op('supervisor-handover')(async (ctx) => {
    const from = { ...place, heal: input.heal };
    const text =
      input.attempt === undefined ? JSON.stringify(from) : launchText(input.attempt, from);
    if (!input.hasParent()) return undefined;
    const written = await ctx.use(settle(input.write(text)));
    if (stopped()) return EXIT.interrupted;
    if (!input.hasParent()) return undefined;
    if (written.kind === 'ok') return EXIT.renew;
    const why = 'the handover file cannot be written';
    input.event('supervisor-renew-refused', { restart: place.restart, why });
    return undefined;
  });
}

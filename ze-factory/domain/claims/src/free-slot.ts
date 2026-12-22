import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isNotFound, isShellName } from '@better-effect/zf-session-host-contract';
import type { Agent } from '@better-effect/zf-session-host-contract';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { noteOnce } from './candidate-skip.ts';
import type { CandidatePorts } from './candidate-ports.ts';

export type FreeProbe =
  | { readonly kind: 'seen'; readonly agent: Agent | undefined; readonly shell: boolean }
  | { readonly kind: 'gone' }
  | { readonly kind: 'silent' };

const SILENT: FreeProbe = Object.freeze({ kind: 'silent' });

function hostKey(slot: string): string {
  return `free-slot-host-${slot}`;
}

function warnOnce(ports: CandidatePorts, slot: string, why: string): void {
  noteOnce(ports, hostKey(slot), () => {
    ports.log.warn(
      `contribute: ${slot}: the session host gave no answer for the free slot (${why}); the slot stays as it is`,
    );
  });
}

function answered(ports: CandidatePorts, slot: string): void {
  ports.memory.said.delete(hostKey(slot));
}

function foregroundOf(ports: CandidatePorts, slot: string): Op<FreeProbe, StateError> {
  return op<{ errors: StateError }>('free-slot-foreground')(async (ctx): Promise<FreeProbe> => {
    const found = await ctx.use(settle(ports.core.foreground(slot)));
    if (found.kind === 'ok') {
      answered(ports, slot);
      return {
        kind: 'seen',
        agent: undefined,
        shell: found.value?.every((each) => isShellName(each)) === true,
      };
    }
    if (found.kind === 'failure' && isNotFound(found.error.code)) return { kind: 'gone' };
    warnOnce(ports, slot, found.kind === 'failure' ? found.error.code : found.kind);
    return SILENT;
  });
}

export function probeFreeSlot(ports: CandidatePorts, slot: string): Op<FreeProbe, StateError> {
  return op<{ errors: StateError }>('free-slot-probe')(async (ctx): Promise<FreeProbe> => {
    const found = await ctx.use(settle(ports.core.agent(slot)));
    if (found.kind !== 'ok') {
      warnOnce(ports, slot, found.kind === 'failure' ? found.error.code : found.kind);
      return SILENT;
    }
    if (found.value !== undefined) {
      answered(ports, slot);
      return { kind: 'seen', agent: found.value, shell: false };
    }
    return ctx.use(foregroundOf(ports, slot));
  });
}

export function markTerminalGone(ports: CandidatePorts, slot: SlotRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('free-slot-terminal-gone')(async (ctx) => {
    await ctx.use(
      ports.state.update((state) => ({
        ...state,
        slots: state.slots.map((each) =>
          each.slot === slot.slot
            ? { ...each, session: { ...each.session, state: 'not-started', clearedAt: null } }
            : each,
        ),
      })),
    );
    ports.log.event({
      slot: slot.slot,
      event: 'free-slot-terminal-gone',
      detail: { code: 'not_found' },
    });
  });
}

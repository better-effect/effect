import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isNotFound, isShellName } from '@better-effect/zf-session-host-contract';
import type { Agent, HostTerminal } from '@better-effect/zf-session-host-contract';
import { CORE_CODES } from '@better-effect/zf-model';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { noteOnce } from './candidate-skip.ts';
import type { CandidatePorts } from './candidate-ports.ts';

export type FreeProbe =
  | { readonly kind: 'seen'; readonly agent: Agent | undefined; readonly shell: boolean }
  | { readonly kind: 'gone' }
  | { readonly kind: 'silent' };

export const PROBE_WIDTH = 8;
const LIST_KEY = 'free-slots-list';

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

function holdsShell(foreground: readonly string[] | undefined): boolean {
  return foreground?.every((each) => isShellName(each)) === true;
}

function foregroundOf(ports: CandidatePorts, slot: string): Op<FreeProbe, StateError> {
  return op<{ errors: StateError }>('free-slot-foreground')(async (ctx): Promise<FreeProbe> => {
    const found = await ctx.use(settle(ports.core.foreground(slot)));
    if (found.kind === 'ok') {
      answered(ports, slot);
      return {
        kind: 'seen',
        agent: undefined,
        shell: holdsShell(found.value),
      };
    }
    if (found.kind === 'failure' && isNotFound(found.error.code)) return { kind: 'gone' };
    warnOnce(ports, slot, found.kind === 'failure' ? found.error.code : found.kind);
    return SILENT;
  });
}

function probeFreeSlot(ports: CandidatePorts, slot: string): Op<FreeProbe, StateError> {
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

function listedRows(
  ports: CandidatePorts,
): Op<ReadonlyMap<string, readonly HostTerminal[]>, StateError> {
  return op<{ errors: StateError }>('free-slots-list')(async (ctx) => {
    const listed = await ctx.use(settle(ports.core.terminals()));
    if (listed.kind !== 'ok') {
      const why = listed.kind === 'failure' ? listed.error.code : listed.kind;
      noteOnce(ports, LIST_KEY, () => {
        ports.log.warn(
          `contribute: the session host gave no list of its terminals (${why}); the runner reads each free slot alone`,
        );
      });
      return new Map();
    }
    ports.memory.said.delete(LIST_KEY);
    return Map.groupBy(listed.value, (row) => row.name);
  });
}

function provenBy(slot: SlotRecord, rows: readonly HostTerminal[]): FreeProbe | undefined {
  const [row, ...others] = rows;
  const isProof =
    row !== undefined &&
    others.length === 0 &&
    row.ours &&
    row.ended === undefined &&
    row.address === slot.terminal?.address;
  if (!isProof) return undefined;
  const { agent } = row;
  return { kind: 'seen', agent, shell: agent === undefined && holdsShell(row.foreground) };
}

export function probeFreeSlots(
  ports: CandidatePorts,
  slots: readonly SlotRecord[],
): Op<ReadonlyMap<string, FreeProbe>, StateError> {
  return op<{ errors: StateError }>('free-slots-probe')(async (ctx) => {
    const probes = new Map<string, FreeProbe>();
    if (ports.listSlots === true && slots.length > 0) {
      const rows = await ctx.use(listedRows(ports));
      for (const slot of slots) {
        const named = rows.get(slot.slot) ?? [];
        if (named.length > 0 && named.every((row) => !row.ours)) {
          warnOnce(ports, slot.slot, CORE_CODES.notOurs);
          probes.set(slot.slot, SILENT);
          continue;
        }
        const proven = provenBy(slot, named);
        if (proven === undefined) continue;
        answered(ports, slot.slot);
        probes.set(slot.slot, proven);
      }
    }
    const alone = slots.filter((slot) => !probes.has(slot.slot));
    const read = await ctx.use(
      all(
        alone.map((slot) => probeFreeSlot(ports, slot.slot)),
        { concurrency: PROBE_WIDTH },
      ),
    );
    for (const [at, slot] of alone.entries()) probes.set(slot.slot, read[at] ?? SILENT);
    return probes;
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

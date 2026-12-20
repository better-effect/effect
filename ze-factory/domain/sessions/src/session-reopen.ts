import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { SlotRecord } from '@better-effect/zf-model/internal/model.ts';
import type { TerminalRow } from '@better-effect/zf-session-host-contract/internal/session-host.ts';
import { coreWhy, GO, notStarted, stop } from './session-boot.ts';
import type { Mid } from './session-boot.ts';
import { recordOf } from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import { whereLabel } from './slots.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';
import { tried } from '@better-effect/zf-model/internal/try-op.ts';

export const MISSING = 'the terminal is gone';

export function lostReasonOf(rows: readonly TerminalRow[], slot: string): string | undefined {
  const same = rows.filter((row) => row.name === slot);
  if (same.some((row) => row.ended === undefined)) return undefined;
  return same.find((row) => row.ended !== undefined)?.ended ?? MISSING;
}

export function reopenTerminal(
  deps: SessionDeps,
  record: SlotRecord,
  reason: string,
): Op<Mid, StateError> {
  return op<{ errors: StateError }>('session-reopen')(async (ctx) => {
    const made = await ctx.use(
      tried(
        deps.core.open({
          name: record.slot,
          cwd: deps.paths.mainClone,
          shell: deps.shellPath,
          where: whereLabel(record.slot, record.model),
          space: deps.space,
        }),
      ),
    );
    if (!made.ok) {
      deps.log.event({
        slot: record.slot,
        event: 'session-lost',
        detail: { reason, reopened: false, failure: made.error.code },
      });
      return stop(notStarted(coreWhy(made.error.code)));
    }
    deps.log.event({
      slot: record.slot,
      event: 'session-lost',
      detail: {
        reason,
        reopened: true,
        from: record.terminal?.address ?? '',
        to: made.value.address,
      },
    });
    await ctx.use(
      patchSlot(deps.book, record.slot, (held) => ({
        ...held,
        terminal: { name: made.value.name, address: made.value.address },
        session: { ...held.session, state: 'not-started', clearedAt: null, startedIn: null },
      })),
    );
    return GO;
  });
}

export function reopened(deps: SessionDeps, slot: string): Op<Mid, StateError> {
  return op<{ errors: StateError }>('session-reopened')(async (ctx) => {
    const record = recordOf(deps, slot);
    if (record === undefined || record.terminal === null) return GO;
    const rows = await ctx.use(tried(deps.core.terminals()));
    if (!rows.ok) return GO;
    const reason = lostReasonOf(rows.value, slot);
    return reason === undefined ? GO : ctx.use(reopenTerminal(deps, record, reason));
  });
}

import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { isShellName } from '@better-effect/zf-session-host-contract';
import type { HostTerminal } from '@better-effect/zf-session-host-contract';
import { nowIso } from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';

function isIdleShell(record: SlotRecord, rows: readonly HostTerminal[]): boolean {
  const [row, ...others] = rows;
  return (
    row !== undefined &&
    others.length === 0 &&
    row.ours &&
    row.ended === undefined &&
    row.agent === undefined &&
    row.address === record.terminal?.address &&
    row.foreground?.every((program) => isShellName(program)) === true
  );
}

export function provenShells(
  deps: SessionDeps,
  rows: readonly HostTerminal[],
  slots: readonly string[],
): ReadonlySet<string> {
  const byName = Map.groupBy(rows, (row) => row.name);
  const wanted = new Set(slots);
  return new Set(
    deps.book
      .get()
      .slots.filter(
        (record) =>
          wanted.has(record.slot) &&
          deps.harnessOf(record.harness) !== undefined &&
          isIdleShell(record, byName.get(record.slot) ?? []),
      )
      .map((record) => record.slot),
  );
}

export function markProven(
  deps: SessionDeps,
  proven: ReadonlySet<string>,
  coreID: string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('ensure-mark-proven')(async (ctx) => {
    if (proven.size === 0) return;
    const clearedAt = nowIso(deps);
    await ctx.use(
      deps.book.update((state) => ({
        ...state,
        slots: state.slots.map((record) =>
          proven.has(record.slot)
            ? {
                ...record,
                session: { ...record.session, state: 'cleared', clearedAt, startedIn: coreID },
              }
            : record,
        ),
      })),
    );
    deps.log.event({ event: 'slots-proven', detail: { slots: proven.size } });
  });
}

import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { CORE_CODES, CORE_LABELS, CORE_OWNER, tried } from '@better-effect/zf-model';
import type { CoreError } from '@better-effect/zf-model';
import { isNotFound } from '@better-effect/zf-session-host-contract';
import type { HostTerminal } from '@better-effect/zf-session-host-contract';
import { labelsOf } from './core-decode.ts';
import { failure } from './core-failure.ts';

export type CoreCall = (
  method: string,
  params: Readonly<Record<string, unknown>>,
  limit?: number,
) => Op<unknown, CoreError>;

interface Known {
  readonly address: string;
  readonly labels: Readonly<Record<string, string>>;
}

export interface Guard {
  readonly act: <A>(name: string, write: (address: string) => Op<A, CoreError>) => Op<A, CoreError>;
  readonly label: (name: string, labels: Readonly<Record<string, string>>) => Op<void, CoreError>;
  readonly remember: (
    name: string,
    address: string,
    labels: Readonly<Record<string, string>>,
  ) => void;
  readonly forget: (name: string) => void;
  readonly prune: (rows: readonly HostTerminal[]) => void;
  readonly learn: (rows: readonly HostTerminal[]) => void;
}

function notOurs(why: string): CoreError {
  return failure(why, CORE_CODES.notOurs, true);
}

function covers(
  known: Readonly<Record<string, string>>,
  wanted: Readonly<Record<string, string>>,
): boolean {
  return Object.entries(wanted).every(([key, value]) => known[key] === value);
}

function verified(
  call: CoreCall,
  instance: string,
  name: string,
  known: Map<string, Known>,
): Op<Known, CoreError> {
  return op<{ errors: CoreError }>('core-verify')(async (ctx) => {
    const read = await ctx.use(tried(call('terminal.get', { terminal: name })));
    if (!read.ok) return ctx.fail(failure(read.error.message, read.error.code, true));
    const raw = propertyOf(read.value, 'labels', isRecord);
    const address = propertyOf(read.value, 'address', isString);
    if (raw?.[CORE_LABELS.owner] !== CORE_OWNER || address === undefined) {
      return ctx.fail(notOurs(`the terminal ${name} is not a terminal of the agent-director`));
    }
    const held = raw[CORE_LABELS.instance];
    if (held !== undefined && held !== instance) {
      return ctx.fail(notOurs(`the terminal ${name} belongs to another runner instance`));
    }
    if (held === undefined) {
      const added = await ctx.use(
        tried(
          call('terminal.label', {
            terminal: address,
            labels: { [CORE_LABELS.instance]: instance },
          }),
        ),
      );
      if (!added.ok) return ctx.fail(failure(added.error.message, added.error.code, true));
    }
    const entry = {
      address,
      labels: { ...labelsOf(read.value), [CORE_LABELS.instance]: instance },
    };
    known.set(name, entry);
    return entry;
  });
}

export function guardOf(call: CoreCall, instance: string): Guard {
  const known = new Map<string, Known>();
  const act = <A>(name: string, write: (address: string) => Op<A, CoreError>): Op<A, CoreError> =>
    op<{ errors: CoreError }>('core-guarded')(async (ctx) => {
      const cached = known.get(name);
      if (cached !== undefined) {
        const first = await ctx.use(tried(write(cached.address)));
        if (first.ok) return first.value;
        if (!isNotFound(first.error.code)) return ctx.fail(first.error);
        known.delete(name);
      }
      const entry = await ctx.use(verified(call, instance, name, known));
      return ctx.use(write(entry.address));
    });
  const merged = (name: string, labels: Readonly<Record<string, string>>): void => {
    const entry = known.get(name);
    if (entry !== undefined) known.set(name, { ...entry, labels: { ...entry.labels, ...labels } });
  };
  return {
    act,
    label: (name, labels) =>
      op<{ errors: CoreError }>('core-guard-label')(async (ctx) => {
        const entry = known.get(name) ?? (await ctx.use(verified(call, instance, name, known)));
        if (covers(entry.labels, labels)) return;
        await ctx.use(
          act(name, (address) => call('terminal.label', { terminal: address, labels })),
        );
        merged(name, labels);
      }),
    remember: (name, address, labels) => {
      known.set(name, { address, labels });
    },
    forget: (name) => {
      known.delete(name);
    },
    prune: (rows) => {
      for (const row of rows) {
        const entry = known.get(row.name);
        if (entry === undefined) continue;
        const same = entry.address === row.address;
        if (row.ended === undefined ? !same : same) known.delete(row.name);
      }
    },
    learn: (rows) => {
      const live = rows.filter((row) => row.ended === undefined);
      for (const [name, same] of Map.groupBy(live, (row) => row.name)) {
        const [row] = same;
        const labels = row?.labels ?? {};
        const isOwn = row?.ours === true && labels[CORE_LABELS.instance] === instance;
        if (row === undefined || same.length > 1 || !isOwn || known.has(name)) continue;
        known.set(name, { address: row.address, labels });
      }
    },
  };
}

import type { Claimed } from '@better-effect/zf-claims';
import { newKit, savedMsOf } from '@better-effect/zf-work-order';
import type { OrderKit } from '@better-effect/zf-work-order';
import type { Log } from '@better-effect/zf-ports';
import { levelOf } from './ready-state.ts';
import type { ReadyMemory } from './ready-state.ts';

export interface TakenKit {
  readonly kit: OrderKit;
  readonly since: number;
}

export interface AdoptKitPorts {
  readonly log: Log;
  readonly now: () => number;
  readonly maxAgeMs: number;
}

export function takeKit(
  ports: AdoptKitPorts,
  memory: ReadyMemory,
  claimed: Pick<Claimed, 'issue' | 'state'>,
): TakenKit | undefined {
  const entry = memory.entries.get(claimed.issue);
  if (entry === undefined) return undefined;
  memory.entries.delete(entry.issue);
  memory.dry = false;
  entry.flag.aborted = true;
  if (entry.state !== claimed.state) return undefined;
  return { kit: newKit(ports.now, ports.maxAgeMs, entry.cells), since: entry.since };
}

export function noteKit(
  ports: AdoptKitPorts,
  memory: ReadyMemory,
  input: {
    readonly claimed: Pick<Claimed, 'slot' | 'runId' | 'issue' | 'state'>;
    readonly taken: TakenKit | undefined;
    readonly orderMs: number;
  },
): void {
  const { claimed, taken, orderMs } = input;
  const { slot, runId, issue, state } = claimed;
  const uses = taken?.kit.uses ?? [];
  const kept = uses.filter((use) => use.kept).map((use) => use.part);
  const common = { issue, state, orderMs, level: levelOf(memory) };
  if (taken === undefined || kept.length === 0) {
    ports.log.event({ slot, runId, event: 'ready-missed', detail: common });
    return;
  }
  ports.log.event({
    slot,
    runId,
    event: 'ready-adopted',
    detail: {
      ...common,
      savedMs: savedMsOf(uses),
      ageMs: ports.now() - taken.since,
      kept,
      refreshed: uses.filter((use) => !use.kept).map((use) => use.part),
    },
  });
}

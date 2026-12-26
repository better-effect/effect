import type { LaunchMemory } from './launch-kit.ts';
import type { SessionDeps } from './session-kit.ts';

const KEYED_BY_RUN: readonly (keyof LaunchMemory)[] = Object.freeze([
  'firstTry',
  'blockedSince',
  'followSends',
  'starts',
  'startWhy',
  'refunds',
  'denials',
  'turnAtSend',
  'boxBefore',
  'unproven',
]);

function liveKeys(deps: SessionDeps): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const record of deps.book.get().slots) {
    keys.add(record.slot);
    if (record.run !== null) keys.add(record.run.runId);
  }
  return keys;
}

function runPartOf(key: string): string {
  const cut = key.indexOf('|');
  return cut === -1 ? key : key.slice(0, cut);
}

export function forgetEndedRuns(deps: SessionDeps, memory: LaunchMemory): number {
  const live = liveKeys(deps);
  let dropped = 0;
  for (const name of KEYED_BY_RUN) {
    const map: Map<string, unknown> = memory[name];
    for (const key of map.keys()) {
      if (live.has(runPartOf(key))) continue;
      map.delete(key);
      dropped += 1;
    }
  }
  return dropped;
}

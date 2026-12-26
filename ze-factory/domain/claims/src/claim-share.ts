import { OWN_HINT, URGENT_PRIORITIES, baseState } from '@better-effect/tools-pick';
import type { Pick } from '@better-effect/tools-pick';
import type { ParsedMarker } from '@better-effect/zf-process-rules';

export const PEER_LIVE_MS = 3_600_000;
const FNV_START = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

export type Peers = Map<string, number>;

export function runnerOf(worker: string): string {
  const end = worker.lastIndexOf('/');
  return end <= 0 ? worker : worker.slice(0, end);
}

export function notePeers(peers: Peers, markers: readonly ParsedMarker[]): void {
  for (const marker of markers) {
    if (marker.kind !== 'claim') continue;
    const at = Date.parse(marker.editedAt);
    const runner = runnerOf(marker.worker);
    if (Number.isFinite(at) && at > (peers.get(runner) ?? 0)) peers.set(runner, at);
  }
}

function weightOf(runner: string, issue: number): number {
  let hash = FNV_START;
  for (const char of `${String(issue)}#${runner}#${String(issue)}`) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), FNV_PRIME) >>> 0;
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85_eb_ca_6b) >>> 0;
  return (hash ^ (hash >>> 13)) >>> 0;
}

export interface ShareInput {
  readonly me: string;
  readonly peers: ReadonlyMap<string, number>;
  readonly now: number;
}

export function peersOf({ me, peers, now }: ShareInput): readonly string[] {
  return [...peers]
    .filter(([runner, at]) => runner !== me && now - at < PEER_LIVE_MS)
    .map(([runner]) => runner);
}

export function inShare(issue: number, me: string, others: readonly string[]): boolean {
  const mine = weightOf(me, issue);
  return others.every((other) => {
    const theirs = weightOf(other, issue);
    return mine === theirs ? me < other : mine > theirs;
  });
}

function isFreshPlan(line: Pick): boolean {
  return (
    baseState(line.state) === 'plan' &&
    line.pull === undefined &&
    line.hint !== OWN_HINT &&
    !URGENT_PRIORITIES.includes(line.priority)
  );
}

export function splitShare(
  lines: readonly Pick[],
  input: ShareInput & { readonly wanted: readonly number[] },
): { readonly own: readonly Pick[]; readonly later: readonly Pick[] } {
  const others = peersOf(input);
  if (others.length === 0) return { own: lines, later: [] };
  const isLater = (line: Pick): boolean =>
    isFreshPlan(line) &&
    !input.wanted.includes(line.number) &&
    !inShare(line.number, input.me, others);
  return {
    own: lines.filter((line) => !isLater(line)),
    later: lines.filter((line) => isLater(line)),
  };
}

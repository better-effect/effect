import type { VendorPolicy } from '@better-effect/zf-model';
import type { Artifact, Contributors, ItemMarker, MarkerWord } from './eligibility-types.ts';

export const AUTHOR_WORDS: Readonly<Record<Artifact, readonly MarkerWord[]>> = Object.freeze({
  plan: Object.freeze<MarkerWord[]>(['PLAN READY', 'VERIFIED']),
  tests: Object.freeze<MarkerWord[]>(['RED READY', 'DISPUTE ACCEPTED']),
  code: Object.freeze<MarkerWord[]>(['GREEN READY']),
});
const AUTHOR_STAGE: Readonly<Record<Artifact, string>> = Object.freeze({
  plan: 'plan',
  tests: 'red',
  code: 'green',
});
const NO_WORKER = 'author marker without a worker id';

export function planClaimBefore(
  m: readonly ItemMarker[],
  marker: ItemMarker,
): ItemMarker | undefined {
  const at = m.indexOf(marker);
  return m
    .slice(0, Math.max(at, 0))
    .findLast((earlier) => earlier.word === 'CLAIM' && earlier.fields.get('stage') === 'plan');
}

function workerOf(marker: ItemMarker, key: string): string | undefined {
  return marker.fields.get(key) ?? marker.fields.get('worker') ?? marker.fields.get('author');
}

export function leaseBefore(
  m: readonly ItemMarker[],
  marker: ItemMarker,
  artifact: Artifact,
): ItemMarker | undefined {
  const at = m.indexOf(marker);
  const last = m
    .slice(0, Math.max(at, 0))
    .findLast((earlier) => earlier.word === 'CLAIM' || earlier.word === 'RELEASED');
  if (last === undefined || last.word !== 'CLAIM') return undefined;
  if (last.fields.get('stage') !== AUTHOR_STAGE[artifact]) return undefined;
  const until = Date.parse(last.fields.get('lease-until') ?? '');
  const posted = Date.parse(marker.createdAt);
  return Number.isNaN(until) || Number.isNaN(posted) || posted > until ? undefined : last;
}

export function contributorsOf(m: readonly ItemMarker[], artifact: Artifact): Contributors {
  const ids = new Set<string>();
  const unknown: string[] = [];
  for (const marker of m.filter((each) => AUTHOR_WORDS[artifact].includes(each.word))) {
    const claim = marker.word === 'VERIFIED' ? planClaimBefore(m, marker) : undefined;
    const named = claim === undefined ? workerOf(marker, 'planner') : claim.fields.get('worker');
    const id = named ?? leaseBefore(m, marker, artifact)?.fields.get('worker');
    if (id !== undefined) ids.add(id);
    else unknown.push(marker.word === 'VERIFIED' ? 'VERIFIED with no plan claim' : NO_WORKER);
  }
  const [why] = unknown;
  return why === undefined ? { kind: 'ok', ids } : { kind: 'unknown', why, ids };
}

export function knownContributors(
  m: readonly ItemMarker[],
  artifact: Artifact,
  policy: VendorPolicy,
): Contributors & { readonly dropped: boolean } {
  const read = contributorsOf(m, artifact);
  return read.kind === 'unknown' && policy.unknownAuthorsAllowed === true
    ? { kind: 'ok', ids: read.ids, dropped: true }
    : { ...read, dropped: false };
}

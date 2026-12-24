import type { VendorPolicy } from '@better-effect/zf-model';
import type { Artifact, Contributors, ItemMarker, MarkerWord } from './eligibility-types.ts';

export const AUTHOR_WORDS: Readonly<Record<Artifact, readonly MarkerWord[]>> = Object.freeze({
  plan: Object.freeze<MarkerWord[]>(['PLAN READY', 'VERIFIED']),
  tests: Object.freeze<MarkerWord[]>(['RED READY', 'DISPUTE ACCEPTED']),
  code: Object.freeze<MarkerWord[]>(['GREEN READY']),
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

function redHolderBefore(m: readonly ItemMarker[], marker: ItemMarker): string | undefined {
  const at = m.indexOf(marker);
  const claim = m.slice(0, Math.max(at, 0)).findLast((earlier) => earlier.word === 'CLAIM');
  return claim?.fields.get('stage') === 'red' ? claim.fields.get('worker') : undefined;
}

function workerOf(m: readonly ItemMarker[], marker: ItemMarker, key: string): string | undefined {
  const named = marker.fields.get(key) ?? marker.fields.get('worker');
  return marker.word === 'DISPUTE ACCEPTED' ? (named ?? redHolderBefore(m, marker)) : named;
}

export function contributorsOf(m: readonly ItemMarker[], artifact: Artifact): Contributors {
  const ids = new Set<string>();
  const unknown: string[] = [];
  for (const marker of m.filter((each) => AUTHOR_WORDS[artifact].includes(each.word))) {
    const claim = marker.word === 'VERIFIED' ? planClaimBefore(m, marker) : undefined;
    const id = claim === undefined ? workerOf(m, marker, 'planner') : claim.fields.get('worker');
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

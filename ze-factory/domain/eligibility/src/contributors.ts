import type { VendorPolicy } from '@better-effect/zf-model';
import type { Artifact, Contributors, ItemMarker, MarkerWord } from './eligibility-types.ts';

export const AUTHOR_WORDS: Readonly<Record<Artifact, readonly MarkerWord[]>> = Object.freeze({
  plan: Object.freeze<MarkerWord[]>(['PLAN READY', 'VERIFIED']),
  tests: Object.freeze<MarkerWord[]>(['RED READY', 'DISPUTE ACCEPTED']),
  code: Object.freeze<MarkerWord[]>(['GREEN READY']),
});
const CLAIM_STAGE: Readonly<Record<Artifact, string>> = Object.freeze({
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

function filledOf({ fields }: ItemMarker, key: string): string | undefined {
  const text = fields.get(key);
  return text === '' ? undefined : text;
}

function claimersAt(
  m: readonly ItemMarker[],
  marker: ItemMarker,
  artifact: Artifact,
): readonly string[] {
  const claims = m.slice(0, m.indexOf(marker)).filter(({ word }) => word === 'CLAIM');
  const own = claims.filter((claim) => {
    const stage = filledOf(claim, 'stage');
    return stage === undefined || stage === CLAIM_STAGE[artifact];
  });
  const isRead = (claim: ItemMarker): boolean =>
    filledOf(claim, 'stage') !== undefined && filledOf(claim, 'worker') !== undefined;
  const lease = Date.parse(own.at(-1)?.fields.get('lease-until') ?? '');
  return lease >= Date.parse(marker.createdAt) && own.every(isRead)
    ? own.flatMap((claim) => filledOf(claim, 'worker') ?? [])
    : [];
}

export function contributorsOf(m: readonly ItemMarker[], artifact: Artifact): Contributors {
  const ids = new Set<string>();
  const unknown: string[] = [];
  for (const marker of m.filter((each) => AUTHOR_WORDS[artifact].includes(each.word))) {
    const claim = marker.word === 'VERIFIED' ? planClaimBefore(m, marker) : undefined;
    const id =
      claim === undefined
        ? (filledOf(marker, 'planner') ?? filledOf(marker, 'worker'))
        : filledOf(claim, 'worker');
    const writers = id === undefined ? claimersAt(m, marker, artifact) : [id];
    for (const writer of writers) ids.add(writer);
    if (writers.length > 0) continue;
    unknown.push(marker.word === 'VERIFIED' ? 'VERIFIED with no plan claim' : NO_WORKER);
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

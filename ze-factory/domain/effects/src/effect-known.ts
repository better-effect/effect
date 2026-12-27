import { isoOf } from '@better-effect/zf-model';
import type { EffectKind, ResultEffect, TrackerComment } from '@better-effect/zf-model';
import { itemMarkersOf } from '@better-effect/zf-process-rules';
import type { Receipt } from '@better-effect/zf-state';
import type { Gathered } from './effect-gather.ts';
import { labelsAfter } from './effect-labels.ts';

export const CARRY_LIMIT_MS = 60_000;

export const MOVE_AGE_MS = 15_000;

const MOVES_ITEM: readonly EffectKind[] = Object.freeze(['swap-state-label', 'close-issue']);

const KEEPS_FACTS: readonly EffectKind[] = Object.freeze([
  'reply-thread',
  'resolve-thread',
  'reopen-thread',
]);

function relabelled(g: Gathered, effect: ResultEffect): Gathered {
  const labels = labelsAfter(g.facts.labels, [effect]);
  return {
    ...g,
    snapshot: { ...g.snapshot, issue: { ...g.snapshot.issue, labels } },
    facts: { ...g.facts, labels },
  };
}

export function knownBefore(g: Gathered | undefined, effect: ResultEffect): Gathered | undefined {
  return MOVES_ITEM.includes(effect.kind) ? undefined : g;
}

export function youngOf(g: Gathered | undefined, now: number): Gathered | undefined {
  return g !== undefined && now - g.snapshot.readAt <= MOVE_AGE_MS ? g : undefined;
}

export interface Landed {
  readonly body: string;
  readonly receipt: Receipt;
  readonly author: string;
  readonly at: number;
}

type CommentEffect = Extract<ResultEffect, { readonly kind: 'comment' }>;
type CommentSide = 'pullComments' | 'issueComments';

function sideOf(g: Gathered, effect: CommentEffect): CommentSide | undefined {
  if (effect.on === 'pr') return g.snapshot.pull === undefined ? undefined : 'pullComments';
  return (effect.issue ?? g.facts.issue) === g.facts.issue ? 'issueComments' : undefined;
}

function ownComment(landed: Landed, last: string | undefined): TrackerComment | undefined {
  const { comment: id, url } = landed.receipt;
  if (id === undefined || url === undefined) return undefined;
  const later = last !== undefined && Date.parse(last) > landed.at;
  const createdAt = later ? last : isoOf(landed.at);
  return {
    id,
    url,
    author: landed.author,
    createdAt,
    updatedAt: createdAt,
    body: landed.body,
    trusted: true,
  };
}

function commented(
  g: Gathered,
  effect: CommentEffect,
  landed: Landed | undefined,
): Gathered | undefined {
  const side = sideOf(g, effect);
  if (landed === undefined || side === undefined) return undefined;
  if (landed.at - g.snapshot.readAt > CARRY_LIMIT_MS) return undefined;
  const held = g.snapshot[side].filter((each) => each.id !== landed.receipt.comment);
  const own = ownComment(landed, held.at(-1)?.createdAt);
  if (own === undefined) return undefined;
  const snapshot = { ...g.snapshot, [side]: [...held, own] };
  const markers = itemMarkersOf(snapshot);
  return { snapshot, markers, facts: { ...g.facts, markers } };
}

function pullPatched(
  g: Gathered,
  patch: { readonly body: string } | { readonly draft: boolean },
): Gathered | undefined {
  const { pull } = g.snapshot;
  if (pull === undefined) return undefined;
  const next = { ...pull, ...patch };
  return {
    ...g,
    snapshot: { ...g.snapshot, pull: next },
    facts: { ...g.facts, prBody: next.body, prDraft: next.draft },
  };
}

export function knownAfter(
  g: Gathered | undefined,
  effect: ResultEffect,
  wasDone: boolean,
  landed?: Landed,
): Gathered | undefined {
  if (g === undefined) return undefined;
  if (effect.kind === 'push') return undefined;
  if (wasDone || KEEPS_FACTS.includes(effect.kind)) return g;
  if (effect.kind === 'comment') return commented(g, effect, landed);
  const own = effect.kind === 'add-label' || effect.kind === 'remove-label';
  return own && effect.issue === undefined ? relabelled(g, effect) : undefined;
}

function written(
  g: Gathered,
  effect: ResultEffect,
  landed: Landed | undefined,
): Gathered | undefined {
  if (landed === undefined || landed.at - g.snapshot.readAt > CARRY_LIMIT_MS) return undefined;
  const { kind } = effect;
  if (kind === 'file-issue') return g;
  if (kind === 'edit-pr-body') return pullPatched(g, { body: landed.body });
  if (kind === 'mark-pr-ready') return pullPatched(g, { draft: false });
  if (kind === 'convert-pr-to-draft') return pullPatched(g, { draft: true });
  if (kind !== 'edit-issue-body') return undefined;
  const issue = { ...g.snapshot.issue, body: landed.body };
  return { ...g, snapshot: { ...g.snapshot, issue } };
}

export function carriedAfter(
  g: Gathered | undefined,
  effect: ResultEffect,
  wasDone: boolean,
  landed?: Landed,
): Gathered | undefined {
  const known = knownAfter(g, effect, wasDone, landed);
  return known ?? (g === undefined ? undefined : written(g, effect, landed));
}

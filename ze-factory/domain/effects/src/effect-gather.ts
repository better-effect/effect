import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import type { ItemSnapshot, ResultEffect } from '@better-effect/zf-model/internal/documents.ts';
import type { CheckFacts, ItemMarker } from './effect-checks.ts';
import {
  itemMarkersOf,
  newestOfKey,
} from '@better-effect/zf-process-rules/internal/marker-keys.ts';
import type { EffectDeps, EffectInput } from './effect-types.ts';
import { stageOf } from './effect-own.ts';
import type { GitError, TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import { MARKER_LINES } from '@better-effect/zf-process-rules/internal/marker-keys.ts';
import type { MarkerKey } from '@better-effect/zf-process-rules/internal/marker-keys.ts';
import { parseMarker } from '@better-effect/zf-process-rules/internal/markers.ts';
import { grantLinkOf } from '@better-effect/zf-process-rules/internal/grant-url.ts';
import { evidenceOf } from '@better-effect/zf-process-rules/internal/swap-evidence.ts';
import type { SwapFacts } from './transitions.ts';

export interface Gathered {
  readonly snapshot: ItemSnapshot;
  readonly facts: CheckFacts;
  readonly markers: readonly ItemMarker[];
}

const AUTHOR_KEY_OF_STATE: Readonly<Record<string, MarkerKey>> = Object.freeze({
  'plan-review': 'plan-ready',
  'red-review': 'tests-ready',
  'code-review': 'implementation-ready',
});

export function snapshotOf(d: EffectDeps, i: EffectInput): Op<ItemSnapshot, TrackerError> {
  const n = i.order.issue.number;
  return op<{ errors: TrackerError }>('effect-snapshot')(async (ctx) => {
    const { tracker } = d;
    const issue = await ctx.use(tracker.issue(n));
    const issueComments = await ctx.use(tracker.comments(n));
    const pullNumber = i.run.pull ?? (await ctx.use(tracker.openPullOf(`issue-${String(n)}`)));
    const pull = pullNumber === undefined ? undefined : await ctx.use(tracker.pull(pullNumber));
    const pullComments =
      pullNumber === undefined ? [] : await ctx.use(tracker.comments(pullNumber));
    const blockers = await ctx.use(tracker.dependencies(n));
    const claimRefs = await ctx.use(tracker.claimRefs());
    return {
      issue,
      issueComments,
      pull,
      pullComments,
      blockers,
      claimRefs,
      readAt: d.clock.now(),
    };
  });
}

function runCommitsOf(d: EffectDeps, i: EffectInput): Op<readonly string[], GitError> {
  const wt = i.run.worktree?.path;
  const base = i.order.worktree?.baseSha;
  return wt === undefined || base === undefined
    ? op<{ errors: GitError }>('no-run-commits')(async () => Promise.resolve([]))
    : d.git.ownCommits(wt, base);
}

function grantOf(snapshot: ItemSnapshot, i: EffectInput): string | undefined {
  return i.order.facts.independence === 'granted'
    ? grantLinkOf(snapshot, {
        stage: i.order.state,
        agentId: i.order.agentId,
        head: snapshot.pull?.headSha,
      })
    : undefined;
}

export function gather(d: EffectDeps, i: EffectInput): Op<Gathered, TrackerError> {
  return op<{ errors: TrackerError }>('effect-gather')(async (ctx) => {
    const snapshot = await ctx.use(snapshotOf(d, i));
    const remote = await ctx.use(
      attempt(d.git.remoteHead(`issue-${String(i.order.issue.number)}`)),
    );
    const commits = await ctx.use(attempt(runCommitsOf(d, i)));
    const markers = itemMarkersOf(snapshot);
    const authorKey = AUTHOR_KEY_OF_STATE[i.order.state];
    return {
      snapshot,
      markers,
      facts: {
        state: i.order.state,
        issue: i.order.issue.number,
        agentId: i.order.agentId,
        model: i.order.model,
        vendor: i.order.vendor,
        runId: i.order.runId,
        pushedHead: i.run.head === '' ? undefined : i.run.head,
        remoteHead: remote.kind === 'ok' ? remote.value : undefined,
        runCommits: commits.kind === 'ok' ? commits.value : [],
        mainSha: i.order.mainSha,
        scratchBases: [],
        prHead: snapshot.pull?.headSha,
        prBody: snapshot.pull?.body,
        prDraft: snapshot.pull?.draft,
        labels: snapshot.issue.labels,
        markers,
        independence: i.order.facts.independence,
        grantUrl: grantOf(snapshot, i),
        authorModel:
          authorKey === undefined
            ? undefined
            : newestOfKey(markers, authorKey)?.fields.get('model'),
      },
    };
  });
}

export function markerKeyNamed(name: string): MarkerKey | undefined {
  return MARKER_LINES.find((line) => line.key === name)?.key;
}

export function postedKeys(effects: readonly ResultEffect[]): readonly MarkerKey[] {
  return effects.flatMap((effect) => {
    const key = effect.kind === 'comment' ? markerKeyNamed(effect.marker) : undefined;
    return key === undefined ? [] : [key];
  });
}

function claimStageBefore(
  snapshot: ItemSnapshot,
  markers: readonly ItemMarker[],
): string | undefined {
  const frozen = newestOfKey(markers, 'frozen-line-missing');
  if (frozen === undefined) return undefined;
  const claims = snapshot.issueComments.flatMap((comment) => {
    const marker = parseMarker(comment);
    return marker?.kind === 'claim' && Date.parse(marker.createdAt) <= Date.parse(frozen.createdAt)
      ? [marker]
      : [];
  });
  return claims.at(-1)?.stage;
}

export function swapFactsOf(g: Gathered, posted: readonly MarkerKey[]): SwapFacts {
  const label = g.snapshot.issue.labels.find((name) => name.startsWith('stage:'));
  const stage = claimStageBefore(g.snapshot, g.markers);
  const evidence = evidenceOf({
    markers: g.markers,
    agentId: g.facts.agentId,
    prHead: g.facts.prHead,
    issueBody: g.snapshot.issue.body,
  });
  return {
    label: label === undefined ? undefined : stageOf(label.slice('stage:'.length)),
    newestStageMarker: evidence.newest?.key,
    claimStageBeforeFrozenLine: stage === undefined ? undefined : stageOf(stage),
    postedMarkers: posted,
    evidence,
  };
}

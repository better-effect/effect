import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { SKIPPED_KINDS } from '@better-effect/tools-pick';
import { skipOf } from '@better-effect/zf-model';
import type { ClaimChecksConfig, ItemSnapshot, Skip, WorkState } from '@better-effect/zf-model';
import { itemMarkersOf, listsNoRedFiles, newestOfKey } from '@better-effect/zf-process-rules';
import type { ItemMarker } from '@better-effect/zf-process-rules';
import {
  addOpenBlockers,
  dependsOnLine,
  isMissing,
  limitedOnce,
  refIsIn,
  tried,
} from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';

export const STAGE_CORRECTED = 'stage-corrected';

const FENCED: Readonly<RegExp> = Object.freeze(/^(`{3,}|~{3,})[\s\S]*?^\1/mu);
const PERSON_WORD: Readonly<RegExp> = Object.freeze(
  /^(?:APPROVED BY A PERSON|ANSWER \(|SETTLED by )/u,
);
const SHORT_SHA = 7;

export type StartRefusal =
  | ({ readonly kind: 'skip' } & Skip)
  | { readonly kind: 'unknown'; readonly why: string };

interface CheckedStart {
  readonly snapshot: ItemSnapshot;
  readonly state: WorkState;
  readonly checks: ClaimChecksConfig;
}

function numbersIn(text: string): readonly number[] {
  return [...text.matchAll(/#(\d+)/gu)].map((found) => Number(found[1]));
}

export function buildsOnLine(body: string): readonly number[] {
  const text = body.replaceAll(new RegExp(FENCED.source, 'gmu'), '').replaceAll(/`[^`\n]*`/gu, '');
  const found = text.matchAll(
    /(?<!\b(?:not|never|longer|no)[ \t]+)\b(?:builds on|blocked by|needs)[ \t]+(#\d+(?:(?:[ \t]*,[ \t]*(?:and[ \t]+)?|[ \t]+and[ \t]+)#\d+)*)/giu,
  );
  return [...new Set([...found].flatMap((each) => numbersIn(each[1] ?? '')))];
}

function buildsOnCheck(ports: ClaimPorts, snapshot: ItemSnapshot): Op<StartRefusal | undefined> {
  return op('claim-builds-on')(async (ctx) => {
    const { issue, blockers } = snapshot;
    const known = new Set([issue.number, ...blockers.map((blocker) => blocker.number)]);
    for (const number of buildsOnLine(issue.body).filter((each) => !known.has(each))) {
      const read = await ctx.use(tried(ports, () => ports.tracker.issue(number)));
      if (!read.ok && isMissing(read.error)) continue;
      if (!read.ok) return { kind: 'unknown', why: `issue #${String(number)} not read` };
      const { state, labels, body } = read.value;
      const waitsBack = [...buildsOnLine(body), ...dependsOnLine(body)].includes(issue.number);
      const isTracking = labels.some((label) => SKIPPED_KINDS.includes(label));
      if (state !== 'open' || waitsBack || isTracking) continue;
      const why = `the body builds on the open issue #${String(number)}`;
      return { kind: 'skip', ...skipOf('blocker', why) };
    }
    return undefined;
  });
}

export function mainCauseOf(snapshot: ItemSnapshot): readonly number[] {
  const { pull } = snapshot;
  const newest = newestOfKey(itemMarkersOf(snapshot), 'failed-check');
  if (pull === undefined || newest === undefined) return [];
  const isSameHead = newest.body.includes(pull.headSha.slice(0, SHORT_SHA));
  const cause = /^(?:[-*][ \t]+)?cause outside the PR: (.*)$/imu.exec(newest.body)?.[1];
  return isSameHead ? numbersIn(cause ?? '') : [];
}

function mainRedCheck(ports: ClaimPorts, snapshot: ItemSnapshot): Op<StartRefusal | undefined> {
  return op('claim-main-red')(async (ctx) => {
    const { issue, blockers } = snapshot;
    const numbers = mainCauseOf(snapshot).filter((each) => each !== issue.number);
    const added = await ctx.use(addOpenBlockers(ports, { issue: issue.number, numbers, blockers }));
    if (added === 'unknown') return { kind: 'unknown', why: 'the cause on main was not read' };
    if (added === 'none') return undefined;
    const why = 'the failed check has an open cause outside the PR';
    return { kind: 'skip', ...skipOf('blocker', why) };
  });
}

function markersWithReviews(snapshot: ItemSnapshot): readonly ItemMarker[] {
  const reviews = (snapshot.pull?.reviews ?? []).map((review) => ({
    ...review,
    createdAt: review.submittedAt,
    updatedAt: review.submittedAt,
  }));
  return itemMarkersOf({ ...snapshot, pullComments: [...snapshot.pullComments, ...reviews] });
}

function personSpoke(snapshot: ItemSnapshot, since: number): boolean {
  return [...snapshot.issueComments, ...snapshot.pullComments].some(
    (comment) =>
      comment.trusted && Date.parse(comment.createdAt) >= since && PERSON_WORD.test(comment.body),
  );
}

function approves(marker: ItemMarker): boolean {
  const stage = marker.fields.get('stage');
  return marker.key === 'verdict-approved' && (stage === undefined || stage === 'red-review');
}

export function testsStageOf(snapshot: ItemSnapshot): 'red' | 'red-review' | undefined {
  const markers = markersWithReviews(snapshot);
  const plan = newestOfKey(markers, 'plan-ready');
  if (plan === undefined || listsNoRedFiles(snapshot.issue.body, plan.body)) return undefined;
  const at = markers.findLastIndex((marker) => marker.key === 'tests-ready');
  const tests = markers[at];
  if (personSpoke(snapshot, Date.parse((tests ?? plan).createdAt))) return undefined;
  if (tests !== undefined) return markers.slice(at + 1).some(approves) ? undefined : 'red-review';
  return newestOfKey(markers, 'implementation-ready') === undefined ? 'red' : undefined;
}

function approvedTestsCheck(
  ports: ClaimPorts,
  snapshot: ItemSnapshot,
): Op<StartRefusal | undefined> {
  return op('claim-approved-tests')(async (ctx) => {
    const { number } = snapshot.issue;
    const to = testsStageOf(snapshot);
    if (to === undefined || refIsIn(snapshot.claimRefs, `claim/green-${String(number)}`)) {
      return undefined;
    }
    const swap = () => ports.tracker.swapLabel(number, 'stage:green', `stage:${to}`);
    const wrote = await ctx.use(tried(limitedOnce(ports), swap, false));
    if (!wrote.ok) return { kind: 'unknown', why: 'the stage of the tests was not corrected' };
    ports.log.event({ event: STAGE_CORRECTED, detail: { issue: number, from: 'green', to } });
    const why = to === 'red' ? 'no RED READY' : 'no approving verdict on the tests';
    return { kind: 'skip', ...skipOf('stage-moved', `${why}: moved to ${to}`) };
  });
}

export function claimStartCheck(
  ports: ClaimPorts,
  start: CheckedStart,
): Op<StartRefusal | undefined> {
  const { snapshot, state, checks } = start;
  return op('claim-start-check')(async (ctx) => {
    if (checks.buildsOn === true && state === 'plan') {
      return ctx.use(buildsOnCheck(ports, snapshot));
    }
    const isCode = state === 'green' || state === 'code-review';
    if (checks.mainRed === true && isCode) {
      const refused = await ctx.use(mainRedCheck(ports, snapshot));
      if (refused !== undefined) return refused;
    }
    return checks.approvedTests === true && state === 'green'
      ? ctx.use(approvedTestsCheck(ports, snapshot))
      : undefined;
  });
}

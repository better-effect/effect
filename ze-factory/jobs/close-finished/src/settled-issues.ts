import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { STAGE_EVENT_KEYS } from '@better-effect/zf-claims';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import {
  STAGE_PREFIX,
  concludesNotNeeded,
  isMarkerOf,
  itemMarkersOf,
} from '@better-effect/zf-process-rules';
import type { ItemMarker } from '@better-effect/zf-process-rules';
import { OWNER_LABEL, isClaimed } from './close-events.ts';
import type { Board } from './close-events.ts';
import { closeWithEvidence } from './close-issue.ts';
import type { CloseEnd } from './close-issue.ts';
import { looksOf, storedLooks } from './look-notes.ts';
import { visibleLinesOf } from './event-checks.ts';
import { holdOf, saysKeepOpen } from './person-text.ts';
import type { Hold } from './person-text.ts';

export const VERDICT_AGE_MS = 1_800_000;
const SKIPPED_LABELS: readonly string[] = Object.freeze(['epic', 'kind:tracking', OWNER_LABEL]);
const PLAN_STAGES: readonly string[] = Object.freeze(['stage:plan', 'stage:plan-review']);
const AUTHOR_KEYS: readonly string[] = Object.freeze([
  'verified',
  'plan-ready',
  'tests-ready',
  'implementation-ready',
]);
const WORK: Readonly<RegExp> = Object.freeze(
  /^(?:### `?[\w.@-]*[\w@-][./][\w./@-]+|- (?:\*\*)?What\b)/mu,
);
const SHORT_FORM: Readonly<RegExp> = Object.freeze(/^not needed:/imu);
const LONG_FORM: Readonly<RegExp> = Object.freeze(
  /^(?:#+ )?(?:(?:plan )?conclusion:? (?:this issue is )?|this issue is )not needed\b(?! (?:yet|for|until|if|unless|when|before)\b)/imu,
);

export interface SettledItem {
  readonly number: number;
  readonly body: string;
  readonly labels: readonly string[];
  readonly comments: readonly TrackerComment[];
  readonly now: number;
}

export interface SettledClose {
  readonly word: 'Verified' | 'Not needed';
  readonly reason: 'completed' | 'not planned';
  readonly url: string;
  readonly createdAt: string;
}

export type Settled = SettledClose | 'young' | Hold | undefined;

const concludes = (text: string, form: Readonly<RegExp>): boolean =>
  concludesNotNeeded(text) && form.test(text);

function isNotNeeded(body: string): boolean {
  const text = visibleLinesOf(body).join('\n');
  return concludes(text, SHORT_FORM) || concludes(text, LONG_FORM);
}

const stagesOf = (labels: readonly string[]): readonly string[] =>
  labels.filter((label) => label.startsWith(STAGE_PREFIX));

function mayBeSettled({ labels, body }: Pick<BoardIssue, 'labels' | 'body'>): boolean {
  if (labels.some((label) => SKIPPED_LABELS.includes(label))) return false;
  const stages = stagesOf(labels);
  if (stages.length === 0) return true;
  return stages.every((label) => PLAN_STAGES.includes(label)) && isNotNeeded(body);
}

function closeOf(
  { body, labels }: SettledItem,
  author: ItemMarker | undefined,
  { url, createdAt }: Pick<ItemMarker, 'url' | 'createdAt'>,
): SettledClose | undefined {
  if (author?.key === 'verified') {
    return stagesOf(labels).length === 0
      ? { word: 'Verified', reason: 'completed', url, createdAt }
      : undefined;
  }
  if (author?.key !== 'plan-ready' || WORK.test(body)) return undefined;
  return isNotNeeded(body) || concludes(author.body, LONG_FORM)
    ? { word: 'Not needed', reason: 'not planned', url, createdAt }
    : undefined;
}

function heldBy({ body, comments }: SettledItem, verdict: ItemMarker): Hold | undefined {
  const said = saysKeepOpen(visibleLinesOf(body).join('\n')) ? 'text' : undefined;
  return holdOf(comments, verdict) ?? said;
}

export function settledCloseOf(item: SettledItem): Settled {
  if (!mayBeSettled(item)) return undefined;
  const markers = itemMarkersOf({ issueComments: item.comments, pullComments: [] }).filter(
    ({ body, key }) => isMarkerOf(body, item.number) && STAGE_EVENT_KEYS.includes(key),
  );
  const verdict = markers.at(-1);
  if (verdict?.key !== 'verdict-approved' || verdict.fields.get('stage') !== 'plan-review') {
    return undefined;
  }
  const at = Date.parse(verdict.createdAt);
  const author = markers.findLast(({ key }) => AUTHOR_KEYS.includes(key));
  const close = closeOf(item, author, verdict);
  if (close === undefined) return undefined;
  const young = item.now - at < VERDICT_AGE_MS ? 'young' : undefined;
  return heldBy(item, verdict) ?? young ?? close;
}

export type SettledEnd = CloseEnd | 'failed';

interface Look {
  readonly end: SettledEnd | undefined;
  readonly seen: boolean;
}

function lookAt(ports: JobPassPorts, issue: BoardIssue): Op<Look, JobFault> {
  return op<{ errors: JobFault }>('close-finished-settled')(async (ctx): Promise<Look> => {
    const { number, title, body, labels } = issue;
    const comments = await ctx.use(ports.tracker.comments(number));
    const now = ports.clock.now();
    const close = settledCloseOf({ number, body, labels, comments, now });
    if (close === 'young') return { end: undefined, seen: false };
    if (close === undefined) return { end: undefined, seen: true };
    if (close === 'question' || close === 'text') return { end: close, seen: false };
    const { word, reason, url } = close;
    const end = await ctx.use(
      closeWithEvidence(ports, {
        number,
        title,
        body,
        labels,
        word,
        reason,
        said: url,
        lines: [],
        verdict: close,
      }),
    );
    return { end, seen: end === 'closed' };
  });
}

function candidatesOf(board: Board): readonly BoardIssue[] {
  return board.issues
    .filter(
      (issue) =>
        (issue.comments ?? 0) > 0 && mayBeSettled(issue) && !isClaimed(board, issue.number),
    )
    .toSorted((a, b) => a.number - b.number);
}

export function closeSettled(
  ports: JobPassPorts,
  pass: JobPass,
  board: Board,
): Op<readonly SettledEnd[], JobFault> {
  return op<{ errors: JobFault }>('close-finished-settled-all')(async (ctx) => {
    const stored = looksOf(await ctx.use(ports.store.read()));
    const held = new Set(board.issues.map(({ number }) => number));
    const looks = new Map([...stored].filter(([number]) => held.has(number)));
    const ends: SettledEnd[] = [];
    let changed = looks.size !== stored.size;
    for (const issue of candidatesOf(board)) {
      const { number, updatedAt } = issue;
      if (updatedAt !== undefined && looks.get(number) === updatedAt) continue;
      if (!pass.mayGoOn()) break;
      const tried = await ctx.use(attempt(lookAt(ports, issue)));
      const look: Look = tried.kind === 'ok' ? tried.value : { end: 'failed', seen: false };
      if (look.end !== undefined) ends.push(look.end);
      if (look.seen && updatedAt !== undefined) {
        looks.set(number, updatedAt);
        changed = true;
      }
    }
    if (changed) await ctx.use(ports.store.write(storedLooks(looks)));
    return ends;
  });
}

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
  isEventTitle,
  itemMarkersOf,
  touchedAt,
} from '@better-effect/zf-process-rules';
import type { ItemMarker } from '@better-effect/zf-process-rules';
import { OWNER_LABEL, isBlocked, isClaimed } from './close-events.ts';
import type { Board } from './close-events.ts';
import { closeWithEvidence } from './close-issue.ts';
import type { CloseEnd } from './close-issue.ts';
import { looksOf, storedLooks } from './look-notes.ts';
import { clearLinesOf } from './event-checks.ts';
import { holdOf, saysKeepOpen } from './person-text.ts';
import type { Hold } from './person-text.ts';

export const VERDICT_AGE_MS = 1_800_000;
const SKIPPED_LABELS: readonly string[] = Object.freeze(['epic', 'kind:tracking', OWNER_LABEL]);
const REVIEW_STAGE = 'stage:plan-review';
const QUIET_MS = 60_000;
const AUTHOR_KEYS: readonly string[] = Object.freeze([
  'verified',
  'plan-ready',
  'tests-ready',
  'implementation-ready',
]);
const SHORT_FORM: Readonly<RegExp> = Object.freeze(/^not needed:/imu);
const LONG_FORM: Readonly<RegExp> = Object.freeze(
  /^(?:#+ )?(?:(?:plan )?conclusion:? (?:this issue is )?|this issue is )not needed(?!\s*[*_`~]*(?:until|when|yet|if|unless|before|for)\b)(?=[ \t]*(?:\n\n|[.!]|any more\b|(?![\s\S])))/imu,
);

function hasWork(text: string): boolean {
  return text
    .split(/\r?\n/u)
    .some(
      (line) =>
        /^ {0,3}[-*+] (?:\*\*)?What\b/iu.test(line) ||
        (/^ {0,3}#{3,6}[ \t]+/u.test(line) && !LONG_FORM.test(line.trim())),
    );
}

export interface SettledItem {
  readonly number: number;
  readonly body: string;
  readonly labels: readonly string[];
  readonly blockedBy: number;
  readonly updatedAt: string | undefined;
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
  const text = clearLinesOf(body).join('\n');
  return concludes(text, SHORT_FORM) || concludes(text, LONG_FORM);
}

function mayBeSettled(issue: Pick<BoardIssue, 'labels' | 'blockedBy'>): boolean {
  const { labels } = issue;
  if (isBlocked(issue) || labels.some((label) => SKIPPED_LABELS.includes(label))) return false;
  return labels.every((label) => label === REVIEW_STAGE || !label.startsWith(STAGE_PREFIX));
}

function closeOf(
  { body }: SettledItem,
  author: ItemMarker | undefined,
  { url, createdAt }: Pick<ItemMarker, 'url' | 'createdAt'>,
): SettledClose | undefined {
  if (author?.key === 'verified') return { word: 'Verified', reason: 'completed', url, createdAt };
  if (author?.key !== 'plan-ready' || hasWork(body) || hasWork(author.body)) return undefined;
  return isNotNeeded(body) || concludes(clearLinesOf(author.body).join('\n'), LONG_FORM)
    ? { word: 'Not needed', reason: 'not planned', url, createdAt }
    : undefined;
}

function heldBy({ body, comments }: SettledItem, verdict: ItemMarker): Hold | undefined {
  const said = saysKeepOpen(body) ? 'sentence' : undefined;
  return holdOf(comments, verdict) ?? said;
}

function isTouched({ updatedAt = '', comments }: SettledItem): boolean {
  const newest = Math.max(...comments.map((comment) => Date.parse(touchedAt(comment))));
  return !(Date.parse(updatedAt) - newest <= QUIET_MS);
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
  return heldBy(item, verdict) ?? young ?? (isTouched(item) ? 'touched' : close);
}

export type SettledEnd = CloseEnd | 'failed';

export interface SettledResult {
  readonly number: number;
  readonly end: SettledEnd;
}

interface Look {
  readonly end: SettledEnd | undefined;
  readonly seen: boolean;
}

function lookAt(ports: JobPassPorts, issue: BoardIssue): Op<Look, JobFault> {
  return op<{ errors: JobFault }>('close-finished-settled')(async (ctx): Promise<Look> => {
    const { number, title, body, labels, blockedBy, updatedAt } = issue;
    const comments = await ctx.use(ports.tracker.comments(number));
    const now = ports.clock.now();
    const close = settledCloseOf({ number, body, labels, blockedBy, updatedAt, comments, now });
    if (close === 'young') return { end: undefined, seen: false };
    if (close === undefined) return { end: undefined, seen: true };
    if (typeof close === 'string') return { end: close, seen: false };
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
        !isEventTitle(issue.title) &&
        (issue.comments ?? 0) > 0 &&
        mayBeSettled(issue) &&
        !isClaimed(board, issue.number),
    )
    .toSorted((a, b) => a.number - b.number);
}

export function closeSettled(
  ports: JobPassPorts,
  pass: JobPass,
  board: Board,
): Op<readonly SettledResult[], JobFault> {
  return op<{ errors: JobFault }>('close-finished-settled-all')(async (ctx) => {
    const stored = looksOf(await ctx.use(ports.store.read()));
    const held = new Set(board.issues.map(({ number }) => number));
    const looks = new Map([...stored].filter(([number]) => held.has(number)));
    const ends: SettledResult[] = [];
    let changed = looks.size !== stored.size;
    for (const issue of candidatesOf(board)) {
      const { number, updatedAt } = issue;
      if (updatedAt !== undefined && looks.get(number) === updatedAt) continue;
      if (!pass.mayGoOn()) break;
      const tried = await ctx.use(attempt(lookAt(ports, issue)));
      const look: Look = tried.kind === 'ok' ? tried.value : { end: 'failed', seen: false };
      if (look.end !== undefined) ends.push({ number, end: look.end });
      if (look.seen && updatedAt !== undefined) {
        looks.set(number, updatedAt);
        changed = true;
      }
    }
    if (changed) await ctx.use(ports.store.write(storedLooks(looks)));
    return ends;
  });
}

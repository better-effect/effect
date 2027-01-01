import { isCauseLine } from './cause.ts';
import {
  endedQuestionOf,
  openQuestionsOf,
  questionFactsOf,
  questionProse,
  isRunLine,
  touchedAt,
} from '@better-effect/zf-process-rules';
import type { AskFacts } from '@better-effect/zf-process-rules';

import type { TrackerComment } from '@better-effect/zf-model';
import type { LabelTimes } from '@better-effect/zf-ports';
import type { ReplyFacts } from '@better-effect/zf-process-rules';
export const OWNER_LABEL = 'wait:owner';
export const REST_MS = 7_200_000;
export type StayReason =
  | 'kind'
  | 'person-text'
  | 'label-unread'
  | 'no-question'
  | 'never'
  | 'person-act'
  | 'no-number'
  | 'open'
  | 'label-newer'
  | 'label-unexplained'
  | 'reply-keeps-label'
  | 'reply-not-final'
  | 'later-word'
  | 'rest'
  | 'settled-only';
export type FreeVerdict =
  | {
      readonly kind: 'free';
      readonly replies: readonly ReplyFacts[];
      readonly ids: readonly string[];
    }
  | { readonly kind: 'stays'; readonly why: StayReason };
export interface FreeInput {
  readonly labels: readonly string[];
  readonly body: string;
  readonly times: LabelTimes;
  readonly comments: readonly TrackerComment[];
  readonly now: number;
  readonly settledFrees: boolean;
}

export const PROTECTED = Object.freeze([
  'system-change',
  'epic',
  'kind:decision',
  'kind:tracking',
  'kind:question-queue',
  'kind:person-built',
]);
const stays = (why: StayReason): FreeVerdict => ({ kind: 'stays', why });
type Proof = Extract<FreeVerdict, { kind: 'free' }>;
export function replyLine({ ids, replies }: Proof): string {
  const names = ids.map((id) => `Q${id}`).join(', ');
  const has = ids.length === 1 ? 'has its' : 'have their';
  return `${names} ${has} reply: ${replies.at(-1)?.url ?? ''}`;
}
function keepsLabel({ body }: ReplyFacts): boolean {
  return body
    .split(/[.!?\n]/u)
    .some(
      (sentence) =>
        sentence.includes(OWNER_LABEL) &&
        (/\b(stays|keeps|until|remains|back|not)\b/iu.test(sentence) ||
          !/\b(removed|off|goes|gone)\b/iu.test(sentence)),
    );
}
function finalReply({ body }: ReplyFacts): boolean {
  return /\.\s+`wait:owner` is removed\.(?:\s|$)/u.test(questionProse(body));
}
function ordinaryRun(body: string): boolean {
  return (
    isRunLine(body) &&
    (!body.startsWith('RELEASED') ||
      / reason=(?:done|handoff|stopped|lease-expired)(?:\s|$)/u.test(body))
  );
}
function laterThan(c: TrackerComment, reply: ReplyFacts): boolean {
  const time = Date.parse(touchedAt(c)) - Date.parse(reply.at);
  return time > 0 || (time === 0 && c.id > reply.commentId);
}
function laterWord(comments: readonly TrackerComment[], proof: Proof): boolean {
  const own = replyLine(proof);
  const newest = proof.replies.at(-1);
  if (newest === undefined) return true;
  return comments.some(
    (c) =>
      c.trusted &&
      laterThan(c, newest) &&
      !ordinaryRun(c.body) &&
      !isCauseLine(c.body) &&
      c.body.split(/\r?\n/u)[0] !== own,
  );
}
function checkProof(
  input: FreeInput,
  proof: Proof,
  asks: readonly AskFacts[],
  on: number,
): FreeVerdict {
  const { replies } = proof;
  const at = Date.parse(replies.at(-1)?.at ?? '');
  if (replies.some((r) => Date.parse(r.at) <= on)) return stays('label-newer');
  if (!asks.some((q) => Math.abs(Date.parse(q.at) - on) <= 600_000))
    return stays('label-unexplained');
  if (replies.some(keepsLabel)) return stays('reply-keeps-label');
  if (!replies.every(finalReply)) return stays('reply-not-final');
  if (replies.some((r) => r.edited) || laterWord(input.comments, proof)) return stays('later-word');
  return input.now - at < REST_MS ? stays('rest') : proof;
}
function hold(asks: readonly AskFacts[], period: readonly AskFacts[]): StayReason | undefined {
  if (period.length === 0) return 'no-question';
  if (asks.some((q) => q.kind === 'question' && q.never !== undefined)) return 'never';
  if (period.some((q) => q.kind !== 'question') || asks.some((q) => q.kind === 'merge'))
    return 'person-act';
  if (asks.some((q) => q.kind === 'question' && q.id === undefined)) return 'no-number';
  return undefined;
}
function proofOf(input: FreeInput): FreeVerdict {
  const { labels, body, times, comments } = input;
  if (labels.some((label) => PROTECTED.includes(label))) return stays('kind');
  if (/^#{1,6}\s+What a person\b/imu.test(body)) return stays('person-text');
  const on = Date.parse(times.on ?? '');
  const off = times.off === undefined ? -Infinity : Date.parse(times.off);
  if (!Number.isFinite(on) || !(off < on)) return stays('label-unread');
  if (comments.some((c) => c.trusted && !Number.isFinite(Date.parse(touchedAt(c)))))
    return stays('later-word');
  const { asks, replies } = questionFactsOf(comments);
  const period = asks.filter((q) => Date.parse(q.at) > off);
  const why = hold(asks, period);
  if (why !== undefined) return stays(why);
  if (openQuestionsOf(comments).length !== 0) return stays('open');
  return repliesOf(input, period, replies, on);
}
function repliesOf(
  input: FreeInput,
  period: readonly AskFacts[],
  replies: readonly ReplyFacts[],
  on: number,
): FreeVerdict {
  const ids = [...new Set(period.flatMap((q) => q.id ?? []))];
  const latest = ids.flatMap((id) => replies.findLast((r) => endedQuestionOf(r) === id) ?? []);
  if (latest.length !== ids.length) return stays('open');
  const sorted = latest.toSorted((a, b) => {
    const diff = Date.parse(a.at) - Date.parse(b.at);
    return diff === 0 ? a.commentId - b.commentId : diff;
  });
  return checkProof(input, { kind: 'free', ids, replies: sorted }, period, on);
}
export function freeVerdictOf(input: FreeInput): FreeVerdict {
  const all = proofOf(input);
  if (input.settledFrees || all.kind === 'stays') return all;
  const comments = input.comments.filter((c) => !c.body.trimStart().startsWith('SETTLED by '));
  const owner = proofOf({ ...input, comments });
  return owner.kind === 'free' ? owner : stays('settled-only');
}

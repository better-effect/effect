import {
  asksInBody,
  asksLeftOf,
  questionFactsOf,
  endedQuestionOf,
  needsAct,
  neverOf,
  numbersIn,
  questionProse,
  unansweredOf,
  touchedAt,
} from '@better-effect/zf-process-rules';
import type { AskFacts, QuestionFacts } from '@better-effect/zf-process-rules';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import { causeOf } from './cause.ts';
export const OWN_ASK = 'Asked by the job `questions`.';
export interface OpenQuestion {
  readonly id: string;
  readonly at: string;
  readonly never: string | null;
  readonly off: number;
  readonly wasEnded: boolean;
  readonly isOwn: boolean;
}
export interface ModelFacts {
  readonly hasAsk: boolean;
  readonly needsPerson: boolean;
  readonly questions: readonly OpenQuestion[];
}
interface Seen {
  readonly off: number;
  readonly issue: BoardIssue;
  readonly facts: QuestionFacts;
  readonly comments: readonly TrackerComment[];
  readonly asks: readonly AskFacts[];
  readonly open: readonly AskFacts[];
}
export function protectedText(
  issue: BoardIssue,
  comments: readonly TrackerComment[],
  asks: readonly AskFacts[],
): boolean {
  return (
    /^(?:#{1,6}\s+)?(?:\*\*)?(?:NEEDS-HUMAN|READY FOR OWNER MERGE|MODELS DISAGREE)\b/imu.test(
      questionProse(issue.body),
    ) ||
    neverOf(issue.body) !== undefined ||
    needsAct(issue, comments) ||
    asks.some((a) => a.never !== undefined || a.kind !== 'question')
  );
}
function hasAsk({ issue, comments, asks, open }: Seen): boolean {
  if (asks.length !== 0 || open.length !== 0 || asksInBody(issue)) return true;
  if (/\b(?:NEEDS-HUMAN|READY FOR OWNER|MODELS DISAGREE)\b/iu.test(issue.title)) return true;
  const ids = [...numbersIn(issue.title), ...numbersIn(issue.body)];
  if (ids.length === 0) return issue.title.includes('?') || /^QUESTION\b/u.test(issue.title);
  return unansweredOf(ids, comments).length > 0;
}
function own(ask: AskFacts, comments: readonly TrackerComment[]): boolean {
  const source = comments.find((c) => c.trusted && c.url === ask.url && touchedAt(c) === ask.at);
  return (
    source === undefined ||
    questionProse(source.body)
      .split(/\r?\n/u)
      .some((line) => line.trim() === OWN_ASK)
  );
}
type Read = Readonly<Record<string, string>> | undefined;
export function ownKey(n: number, id?: string): string {
  return `own:${String(n)}${id === undefined ? '' : `:Q${id}`}`;
}
export function wasAskedByJob(
  read: Read,
  n: number,
  question: Pick<AskFacts, 'id' | 'at'>,
): boolean {
  if (question.id === undefined) return false;
  if (read?.[ownKey(n, question.id)] === question.at) return true;
  const span = read?.[ownKey(n)];
  if (span === undefined) return false;
  const [start, end] = span.split(':').map(Number);
  const at = Date.parse(question.at);
  return start !== undefined && end !== undefined && at >= start && at <= end;
}
export function hasOwnQuestion(
  comments: readonly TrackerComment[],
  n: number,
  read: Read,
): boolean {
  const newest = new Map<string, AskFacts>();
  for (const ask of asksLeftOf(comments, -Infinity)) {
    if (ask.kind === 'question') newest.set(ask.id ?? ask.url, ask);
  }
  const ended = new Set(questionFactsOf(comments).replies.map(endedQuestionOf));
  return [...newest.values()].some(
    (ask) =>
      (ask.id !== undefined && ended.has(ask.id)) ||
      own(ask, comments) ||
      wasAskedByJob(read, n, ask),
  );
}
export function modelFactsOf(seen: Seen): { readonly model: ModelFacts; readonly cause?: string } {
  const { issue, comments, facts, asks, open } = seen;
  const newest = new Map<string, AskFacts>();
  for (const ask of open) if (ask.id !== undefined) newest.set(ask.id, ask);
  const ended = new Set(facts.replies.map(endedQuestionOf));
  const questions = [...newest].map(([id, ask]) => ({
    id,
    at: ask.at,
    off: Number.isFinite(seen.off) ? seen.off : 0,
    never: ask.never ?? null,
    wasEnded: ended.has(id),
    isOwn: own(ask, comments),
  }));
  const first = [...newest.values()][0];
  const cause = first === undefined ? undefined : causeOf(comments, first);
  const needsPerson =
    protectedText(issue, comments, asks) || facts.asks.some((a) => a.never !== undefined);
  return {
    model: { questions, hasAsk: hasAsk(seen), needsPerson },
    ...(cause === undefined ? {} : { cause }),
  };
}

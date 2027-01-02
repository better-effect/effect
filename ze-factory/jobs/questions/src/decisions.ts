import { sayOnce } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import {
  questionFactsOf,
  endedQuestionOf,
  openNumbersOf,
  openActsOf,
  needsAct,
  recordIn,
  numbersIn,
  withoutFooter,
  touchedAt,
  isRunLine,
} from '@better-effect/zf-process-rules';
import type { QuestionFacts, ReplyFacts } from '@better-effect/zf-process-rules';
import { storeOf } from './store.ts';
import type { KeptDecision } from './store.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import type {
  BoardIssue,
  TrackerComment,
  TrackerError,
  IssueSnapshot,
} from '@better-effect/zf-model';
import type { IssueStanding } from '@better-effect/zf-ports';
export type MissingPart =
  | 'not-open'
  | 'reopened'
  | 'answer'
  | 'record'
  | 'enforcement'
  | 'later-word'
  | 'dependents';
export interface DecisionInput {
  readonly issue: BoardIssue;
  readonly standing: IssueStanding;
  readonly comments: readonly TrackerComment[];
}
export interface DecisionsDone {
  readonly answers: ReadonlyMap<number, string>;
  readonly closed: readonly number[];
  readonly failed: readonly number[];
  readonly ready: readonly number[];
  readonly unread: readonly number[];
  readonly missing: ReadonlyMap<number, MissingPart>;
}
const TRUSTED_LINE = Object.freeze(/^Enforced by #([1-9]\d*)$/u);
const RECORDED = Object.freeze(
  /^Owner decision Q(\d+) (?:\((DL-[1-9]\d*)\)|\/ (DL-[1-9]\d*)): \S/u,
);
const SYNC_LINE = Object.freeze(/^SYNC [\w-]+: .+ changed — \S.*$/u);
const SIGNATURE = 'Written by the job `questions` of the runner, not by the owner.';
interface Decision {
  readonly record: string;
  readonly answer: ReplyFacts | undefined;
  readonly target: number;
  readonly line: number;
}
type Judgement = Decision | MissingPart;

function isCandidate(issue: BoardIssue): boolean {
  return (
    issue.labels.includes('kind:decision') &&
    !issue.labels.some((label) => label.startsWith('stage:') || label === 'wait:owner')
  );
}
function after(c: TrackerComment, a: ReplyFacts): boolean {
  const diff = Date.parse(touchedAt(c)) - Date.parse(a.at);
  return diff > 0 || (diff === 0 && c.id !== a.commentId);
}
function enforcementOf(c: TrackerComment): number | undefined {
  const id = Number(TRUSTED_LINE.exec(withoutFooter(c.body))?.[1]);
  return Number.isSafeInteger(id) ? id : undefined;
}
function latestLine(comments: readonly TrackerComment[]): TrackerComment | undefined {
  return comments
    .filter((c) => c.trusted && TRUSTED_LINE.test(withoutFooter(c.body)))
    .toSorted((a, b) => {
      const diff = Date.parse(touchedAt(b)) - Date.parse(touchedAt(a));
      return diff === 0 ? b.id - a.id : diff;
    })[0];
}
function firstLineOf(decision: Decision): string {
  return `This decision is answered, recorded and enforced: ${decision.record}, #${String(decision.target)}.`;
}
function isReceipt(c: TrackerComment, decision: Decision): boolean {
  const [first, answer, enforcementLink, signature, ...extra] = c.body.split(/\r?\n/u);
  return (
    c.trusted &&
    first === firstLineOf(decision) &&
    signature === SIGNATURE &&
    extra.length === 0 &&
    (decision.answer === undefined || answer === `Answer: ${decision.answer.url}`) &&
    enforcementLink?.endsWith(`/issues/${String(decision.target)}`) === true
  );
}
function laterWord(c: TrackerComment, d: Decision): boolean {
  if (!c.trusted || isReceipt(c, d) || isRunLine(c.body) || enforcementOf(c) !== undefined)
    return false;
  return (d.answer === undefined || after(c, d.answer)) && !SYNC_LINE.test(withoutFooter(c.body));
}
function allRecorded(replies: readonly ReplyFacts[]): boolean {
  const last = new Map<string | undefined, ReplyFacts>();
  for (const reply of replies) if (reply.kind === 'answer') last.set(endedQuestionOf(reply), reply);
  return [...last.values()].every((r) => recordIn(r.body) !== undefined);
}
function waitsForPerson(input: DecisionInput, recorded: string | undefined): boolean {
  const { issue, comments } = input;
  return (
    needsAct(issue, comments) ||
    openNumbersOf(issue, comments, recorded).length !== 0 ||
    openActsOf(issue, comments).length !== 0
  );
}
function judge(input: DecisionInput): Judgement {
  const { issue, standing } = input;
  if (!standing.open || !isCandidate(issue)) return 'not-open';
  if (standing.reopened) return 'reopened';
  return judgeAnswers(input);
}
function recordedTitle(
  title: string,
): { readonly id: string; readonly record: string } | undefined {
  const match = RECORDED.exec(title);
  const id = match?.[1];
  const record = match?.[2] ?? match?.[3];
  return id === undefined || record === undefined ? undefined : { id, record };
}
function unnumberedAsk(facts: QuestionFacts): boolean {
  return facts.asks.some(
    (a) => a.kind === 'question' && a.id === undefined && numbersIn(a.title).length === 0,
  );
}
function judgeAnswers(input: DecisionInput): Judgement {
  const { issue, comments } = input;
  const facts = questionFactsOf(comments);
  const answer = facts.replies.at(-1);
  const title = answer === undefined ? recordedTitle(issue.title) : undefined;
  if (answer?.kind !== 'answer' && !title) return 'answer';
  if (unnumberedAsk(facts) || waitsForPerson(input, title?.id)) return 'answer';
  return judgeRecord(input, facts.replies, answer, title?.record);
}
function judgeRecord(
  input: DecisionInput,
  replies: readonly ReplyFacts[],
  answer: ReplyFacts | undefined,
  titleRecord: string | undefined,
): Judgement {
  const record = answer === undefined ? titleRecord : recordIn(answer.body);
  if (record === undefined || !allRecorded(replies)) return 'record';
  return enforcement(input, record, answer);
}
function enforcement(
  { issue, comments }: DecisionInput,
  record: string,
  answer: ReplyFacts | undefined,
): Judgement {
  const line = latestLine(comments);
  if (line === undefined) return 'enforcement';
  if (answer !== undefined && Date.parse(touchedAt(line)) <= Date.parse(answer.at))
    return 'enforcement';
  const target = enforcementOf(line);
  if (target === undefined || target === issue.number) return 'enforcement';
  const result = { answer, record, target, line: line.id };
  if (comments.some((c) => laterWord(c, result))) return 'later-word';
  return issue.blocking === 0 ? result : 'dependents';
}
export function missingPartOf(input: DecisionInput): MissingPart | undefined {
  const part = judge(input);
  return typeof part === 'string' ? part : undefined;
}

interface Candidate {
  readonly input: DecisionInput;
  readonly decision: Decision;
}
type Action = 'unread' | 'ready' | 'closed' | 'failed';
interface Outcome {
  readonly answeredAt?: string;
  readonly end: Action | MissingPart;
  readonly keep?: boolean;
}
function unchanged(issue: BoardIssue, current: IssueSnapshot): boolean {
  return (
    current.state === 'open' &&
    current.number === issue.number &&
    current.title === issue.title &&
    current.body === issue.body &&
    current.labels.length === issue.labels.length &&
    issue.labels.every((label) => current.labels.includes(label))
  );
}
function snapshot(
  ports: JobPassPorts,
  pass: JobPass,
  issue: BoardIssue,
  fresh: boolean,
): Op<DecisionInput | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('decision-snapshot')(async (ctx) => {
    const tracker = fresh ? ports.tracker : mayOf(ports.tracker);
    if (!pass.mayGoOn()) return undefined;
    if (fresh) {
      const current = await ctx.use(tracker.issue(issue.number));
      if (!unchanged(issue, current)) return undefined;
    }
    if (!pass.mayGoOn()) return undefined;
    const standing = await ctx.use(tracker.issueStanding(issue.number));
    if (!pass.mayGoOn()) return undefined;
    const comments = await ctx.use(tracker.comments(issue.number));
    return { issue, standing, comments };
  });
}
function sameNotes(
  a: readonly TrackerComment[],
  b: readonly TrackerComment[],
  decision: Decision,
): boolean {
  const original = new Map(a.map((c) => [c.id, c]));
  for (const note of b) {
    const before = original.get(note.id);
    if (before === undefined && isReceipt(note, decision)) continue;
    if (
      before?.body !== note.body ||
      before.trusted !== note.trusted ||
      touchedAt(before) !== touchedAt(note)
    )
      return false;
    original.delete(note.id);
  }
  return original.size === 0;
}
function stillCurrent(
  ports: JobPassPorts,
  pass: JobPass,
  { input, decision }: Candidate,
  posted?: string,
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('decision-confirm')(async (ctx) => {
    const live = await ctx.use(snapshot(ports, pass, input.issue, true));
    if (!live || !pass.mayGoOn() || !sameNotes(input.comments, live.comments, decision))
      return false;
    if (
      posted !== undefined &&
      !live.comments.some((c) => c.trusted && c.body.replaceAll('\r\n', '\n') === posted)
    )
      return false;
    const checked = judge(live);
    return (
      typeof checked !== 'string' &&
      checked.line === decision.line &&
      checked.target === decision.target &&
      checked.record === decision.record
    );
  });
}
function journal(
  ports: JobPassPorts,
  n: number,
  end: 'closing' | 'closed' | 'failed',
): Op<void, JobFault> {
  return op<{ errors: JobFault }>('decision-journal')(async (ctx) => {
    const before = storeOf(await ctx.use(ports.store.read()));
    const closing = new Set(before.closing);
    const closed = new Set(before.closed);
    if (end === 'closing') closing.add(n);
    else closing.delete(n);
    if (end === 'closed') closed.add(n);
    await ctx.use(ports.store.write({ ...before, closing: [...closing], closed: [...closed] }));
  });
}
function closeOnce(ports: JobPassPorts, pass: JobPass, n: number): Op<Action, JobFault> {
  return op<{ errors: JobFault }>('decision-close')(async (ctx): Promise<Action> => {
    if (!pass.mayGoOn()) return 'unread';
    await ctx.use(journal(ports, n, 'closing'));
    if (!pass.mayGoOn()) return 'unread';
    const result = await ctx.use(attempt(ports.tracker.closeIssue(n, 'completed')));
    if (result.kind === 'failed') {
      if (!pass.mayGoOn()) return 'unread';
      const read = await ctx.use(attempt(ports.tracker.issueStanding(n)));
      if (read.kind === 'failed') return 'unread';
      if (read.value.open) {
        await ctx.use(journal(ports, n, 'failed'));
        return 'failed';
      }
    }
    await ctx.use(journal(ports, n, 'closed'));
    return 'closed';
  });
}
function postEvidence(
  ports: JobPassPorts,
  pass: JobPass,
  candidate: Candidate,
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('decision-evidence')(async (ctx) => {
    if (!(await ctx.use(stillCurrent(ports, pass, candidate)))) return false;
    const { input, decision } = candidate;
    const item = input.issue.number;
    const root = `https://github.com/${ports.setup.repository}/issues/`;
    const link = decision.answer?.url ?? `${root}${String(item)}`;
    const lines = [`Answer: ${link}`, `Enforcement: ${root}${String(decision.target)}`, SIGNATURE];
    await ctx.use(sayOnce(ports, { item, firstLine: firstLineOf(decision), lines }));
    return ctx.use(
      stillCurrent(ports, pass, candidate, [firstLineOf(decision), ...lines].join('\n')),
    );
  });
}
function decide(ports: JobPassPorts, pass: JobPass, issue: BoardIssue): Op<Outcome, JobFault> {
  return op<{ errors: JobFault }>('decision-judge')(async (ctx): Promise<Outcome> => {
    const first = await ctx.use(attempt(snapshot(ports, pass, issue, false)));
    if (first.kind === 'failed' || first.value === undefined || !pass.mayGoOn())
      return { end: 'unread' };
    const input = first.value;
    const decision = judge(input);
    if (decision === 'enforcement') {
      const answeredAt = questionFactsOf(input.comments).replies.at(-1)?.at ?? issue.createdAt;
      return { end: decision, keep: true, answeredAt };
    }
    if (decision === 'not-open') return { end: 'unread' };
    if (typeof decision === 'string') return { end: decision, keep: decision !== 'dependents' };
    return ctx.use(finish(ports, pass, { input, decision }));
  });
}
function finish(ports: JobPassPorts, pass: JobPass, candidate: Candidate): Op<Outcome, JobFault> {
  const {
    decision,
    input: { issue },
  } = candidate;
  return op<{ errors: JobFault }>('decision-finish')(async (ctx): Promise<Outcome> => {
    const target = await ctx.use(attempt(ports.tracker.issue(decision.target)));
    if (
      target.kind === 'failed' ||
      target.value.number !== decision.target ||
      target.value.url.toLowerCase() !==
        `https://github.com/${ports.setup.repository.toLowerCase()}/issues/${String(decision.target)}`
    )
      return { end: 'enforcement' };
    if (!pass.mayGoOn()) return { end: 'unread' };
    if (!ports.setup.may('close-decision')) return { end: 'ready' };
    const ok = await ctx.use(attempt(postEvidence(ports, pass, candidate)));
    if (ok.kind === 'failed' || !ok.value) return { end: 'unread' };
    return { end: await ctx.use(closeOnce(ports, pass, issue.number)) };
  });
}
function keptOf(issue: BoardIssue, kept: KeptDecision | undefined): Outcome | undefined {
  if (!isCandidate(issue)) return { end: 'not-open' };
  if (kept === undefined || kept.u !== issue.updatedAt) return undefined;
  if (kept.missing === 'enforcement' && kept.answeredAt === undefined) return undefined;
  return {
    end: kept.missing,
    keep: true,
    ...(kept.answeredAt === undefined ? {} : { answeredAt: kept.answeredAt }),
  };
}
function action(end: Outcome['end']): end is Action {
  return end === 'ready' || end === 'unread' || end === 'closed' || end === 'failed';
}
function keepMissing(
  issue: BoardIssue,
  found: Outcome,
  missing: MissingPart,
  decisions: Record<string, KeptDecision>,
  answers: Map<number, string>,
): void {
  if (missing === 'enforcement' && found.answeredAt !== undefined)
    answers.set(issue.number, found.answeredAt);
  if (found.keep === true && issue.updatedAt !== undefined)
    decisions[String(issue.number)] = {
      u: issue.updatedAt,
      missing,
      ...(found.answeredAt === undefined ? {} : { answeredAt: found.answeredAt }),
    };
}
export function closeDecisions(
  ports: JobPassPorts,
  pass: JobPass,
  board: { readonly issues: readonly BoardIssue[] },
): Op<DecisionsDone, JobFault> {
  return op<{ errors: JobFault }>('decision-pass')(async (ctx) => {
    const stored = storeOf(await ctx.use(ports.store.read()));
    const decisions: Record<string, KeptDecision> = {};
    const missing = new Map<number, MissingPart>();
    const answers = new Map<number, string>();
    const done: Record<Action, number[]> = { closed: [], failed: [], ready: [], unread: [] };
    for (const issue of board.issues) {
      if (!issue.labels.includes('kind:decision')) continue;
      const n = issue.number;
      const key = String(n);
      const found =
        keptOf(issue, stored.decisions?.[key]) ?? (await ctx.use(decide(ports, pass, issue)));
      const { end } = found;
      if (action(end)) done[end].push(n);
      else {
        missing.set(n, end);
        keepMissing(issue, found, end, decisions, answers);
      }
    }
    if (Object.keys(decisions).length > 0 || stored.decisions !== undefined) {
      const latest = storeOf(await ctx.use(ports.store.read()));
      await ctx.use(ports.store.write({ ...latest, decisions }));
    }
    return { ...done, missing, answers };
  });
}

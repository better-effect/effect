import { modelFactsOf } from './model-facts.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_PRIORITY, PRIORITY_ORDER, STAGE_ORDER } from '@better-effect/tools-pick';
import type { JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import type {
  BoardIssue,
  BoardPull,
  PullSnapshot,
  TrackerComment,
  TrackerError,
} from '@better-effect/zf-model';
import type { KeptFacts, KeptWait, QuestionsStore } from './store.ts';
import { mayOf } from '@better-effect/zf-ports';
import type { LabelTimes } from '@better-effect/zf-ports';
import {
  asksLeftOf,
  isRunLine,
  touchedAt,
  endedQuestionOf,
  isEventTitle,
  newestEndOf,
  openQuestionsOf,
  questionFactsOf,
} from '@better-effect/zf-process-rules';
import type {
  AskFacts,
  NamedQuestion,
  QuestionFacts,
  ReplyFacts,
} from '@better-effect/zf-process-rules';
import { OWNER_LABEL, REST_MS, freeVerdictOf } from './free-verdict.ts';
import type { FreeInput, FreeVerdict, StayReason } from './free-verdict.ts';
import { plainText } from './queue-body.ts';
import type { QueuePart } from './queue-body.ts';
export interface WaitFacts extends Pick<KeptFacts, 'model' | 'cause' | 'replies'> {
  readonly toMerge?: number;
  readonly unknownMerge?: boolean;
  readonly number: number;
  readonly url: string;
  readonly blocking: number;
  readonly part: QueuePart;
  readonly said: string;
  readonly more: readonly string[];
  readonly title: string;
  readonly unread?: boolean;
}

interface WaitBoard {
  readonly issues: readonly BoardIssue[];
  readonly pulls: readonly BoardPull[];
}
export interface WaitsRead {
  readonly waits: readonly WaitFacts[];
  readonly ready: readonly number[];
  readonly kept: Readonly<Record<string, KeptWait>>;
  readonly complete: boolean;
}
const UNREAD: KeptFacts = Object.freeze({
  part: 'No question on the issue',
  said: 'not read in this pass',
  title: '',
  sha: undefined,
  again: 'never',
  more: Object.freeze([]),
});
const STAY_WORDS: Readonly<Record<StayReason, string>> = Object.freeze({
  kind: 'this kind of issue needs a person',
  'person-text': 'the body asks a person to act',
  'label-unread': 'the time of the label is not known',
  'no-question': 'no question explains this label',
  never: 'a question has a Never rule',
  'person-act': 'a person still has to act',
  'no-number': 'a question has no number',
  open: 'a question is still open',
  'label-newer': 'the label came later',
  'label-unexplained': 'the label is too far from the question',
  'reply-keeps-label': 'a reply keeps the label',
  'reply-not-final': 'a reply does not say the label is removed',
  'later-word': 'there is an edit or a later word',
  rest: 'the last reply is less than two hours old',
  'settled-only': 'only a settlement frees it',
});
const TITLE_MAX = 80;
const CHECKS_MAX = 3;
const NOT_KNOWN = 'its merge state is not known yet';
const MERGE_WORDS: ReadonlyMap<string, string> = new Map([
  ['dirty', 'it conflicts with main'],
  ['blocked', 'it is blocked'],
  ['unstable', 'its checks are unstable'],
  ['behind', 'it is behind main'],
]);
function rankOf(issue: BoardIssue): readonly number[] {
  const priority = PRIORITY_ORDER.find((p) => issue.labels.includes(p)) ?? DEFAULT_PRIORITY;
  const stage = STAGE_ORDER.findIndex((s) => issue.labels.includes(`stage:${s}`));
  return [
    PRIORITY_ORDER.indexOf(priority),
    stage < 0 ? STAGE_ORDER.length : stage,
    -issue.blocking,
    Date.parse(issue.createdAt),
    issue.number,
  ];
}
function byPickOrder(a: BoardIssue, b: BoardIssue): number {
  const right = rankOf(b);
  for (const [i, n] of rankOf(a).entries()) {
    const diff = n - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
function waitingOf(board: WaitBoard, queue: number): readonly BoardIssue[] {
  return board.issues
    .filter((i) => i.number !== queue && i.labels.includes(OWNER_LABEL))
    .toSorted(byPickOrder);
}
function dayOf(at: string): string {
  return new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
function needsPerson(issue: BoardIssue, open: readonly AskFacts[]): boolean {
  return (
    issue.labels.includes('kind:person-built') ||
    /^#{1,6}\s+What a person\b/imu.test(issue.body) ||
    open.some((a) => a.never === 'person-acts')
  );
}
interface Seen {
  readonly issue: BoardIssue;
  readonly open: readonly AskFacts[];
  readonly asks: readonly AskFacts[];
  readonly facts: QuestionFacts;
  readonly times: LabelTimes;
  readonly verdict: FreeVerdict;
  readonly ended: string | undefined;
}

function replyTo(facts: QuestionFacts, ask: AskFacts): ReplyFacts | undefined {
  return facts.replies.findLast(
    (r) => endedQuestionOf(r) === ask.id && Date.parse(r.at) > Date.parse(ask.at),
  );
}
const namedText = ({ id, issue }: NamedQuestion): string => `waits for Q${id} on #${issue}`;

export function lineTitle({ title }: Pick<BoardIssue, 'title'>): string {
  const plain = plainText(title, title.length);
  return plain.length <= TITLE_MAX ? plain : `${plain.slice(0, TITLE_MAX - 3).toWellFormed()}...`;
}

function askText(issue: BoardIssue, { kind, title, waitsFor }: AskFacts): string {
  if (waitsFor !== undefined) return namedText(waitsFor);
  return kind === 'act' ? `${lineTitle(issue)}: ${title}` : title;
}

function quietPartOf({ issue, asks, facts, ended }: Seen): QueuePart {
  if (asks.length > 0 || facts.asks.some(({ kind }) => kind === 'question')) {
    return 'Answered, and the label stays';
  }
  if (!issue.labels.includes('kind:decision')) return 'No question on the issue';
  return ended === undefined ? 'Questions' : 'Answered, and the label stays';
}

function partOf(seen: Seen): QueuePart {
  const { issue, open } = seen;
  if (isEventTitle(issue.title)) return 'Outside events';
  if (open.length === 0) return quietPartOf(seen);
  if (open.some((ask) => ask.kind === 'merge')) return 'Merges';
  if (needsPerson(issue, open)) return 'A person acts';
  const isAct = ({ kind, waitsFor }: AskFacts): boolean => kind === 'act' && waitsFor === undefined;
  return open.some(isAct) ? 'Escalations' : 'Questions';
}

function settledSaid(replies: readonly ReplyFacts[]): string {
  const last = replies.findLast((r) => r.kind === 'settled');
  const rule = last?.body.split(':')[0]?.slice(0, 60) ?? 'SETTLED';
  const said = `${rule}, but only an owner answer can free it; it waits for you`;
  const answer = replies.findLast((r) => r.kind === 'answer');
  return answer === undefined ? said : `${said}; your answer\n${answer.url}`;
}

const cameBackOf = ({ on, off }: LabelTimes): string | undefined =>
  on === undefined || off === undefined ? undefined : dayOf(on);

function answeredSaid({ asks, facts, times, verdict, ended }: Seen): string {
  if (verdict.kind === 'free') return 'ready to be freed';
  if (verdict.why === 'settled-only') return settledSaid(facts.replies);
  const replies = asks.flatMap((ask) => replyTo(facts, ask) ?? []);
  const last = replies.at(-1)?.at ?? ended;
  const when = last === undefined ? 'answered' : `answered on ${dayOf(last)}`;
  const back = asks.length === 0 ? cameBackOf(times) : undefined;
  if (back !== undefined) return `${when}, the label came back on ${back} with no question`;
  const again =
    verdict.why === 'label-newer' && times.on !== undefined ? ` on ${dayOf(times.on)}` : '';
  return `${when}, but ${STAY_WORDS[verdict.why]}${again}`;
}

function mergeShaOf(open: readonly AskFacts[]): string | undefined {
  const merge = open.findLast(({ kind }) => kind === 'merge');
  return /\bsha=([0-9a-f]{7,40})\b/u.exec(merge?.title ?? '')?.[1];
}

function saidOf(part: QueuePart, seen: Seen): Omit<KeptFacts, 'part' | 'again'> {
  const { issue, open } = seen;
  const sha = mergeShaOf(open);
  const asked = open.filter(({ kind }) => kind !== 'merge');
  const titles = asked.map((ask) => askText(issue, ask));
  if (part === 'Answered, and the label stays') {
    return { said: `${lineTitle(issue)}: ${answeredSaid(seen)}`, more: [], title: '', sha };
  }
  if (part === 'Merges') return { said: 'ready for your merge', more: titles, title: '', sha };
  const [first] = titles;
  if (part === 'Outside events' || first === undefined) {
    return { said: issue.title, more: titles, title: issue.title, sha };
  }
  const waitsFor = asked.length === 1 ? asked[0]?.waitsFor : undefined;
  const facts = { said: first, more: titles.slice(1), title: titles.join('\n'), sha };
  return waitsFor === undefined ? facts : { ...facts, waitsFor };
}

function againOf({ facts, verdict }: Seen): KeptFacts['again'] {
  if (verdict.kind === 'free') return 'free';
  if (verdict.why === 'settled-only') return 'right';
  if (verdict.why === 'rest')
    return Math.max(...facts.replies.map((r) => Date.parse(r.at))) + REST_MS;
  return 'never';
}
function factsOf(seen: Seen): KeptFacts {
  const part = partOf(seen);
  return { ...saidOf(part, seen), part, again: againOf(seen) };
}
export function inputOf(
  issue: Pick<BoardIssue, 'labels' | 'body'>,
  comments: readonly TrackerComment[],
  times: LabelTimes,
  ports: JobPassPorts,
): FreeInput {
  return {
    labels: issue.labels,
    body: issue.body,
    comments,
    times,
    now: ports.clock.now(),
    settledFrees: ports.setup.may('take-settled-wait-off'),
  };
}
function reasonOf(comments: readonly TrackerComment[], on: string | undefined): string | undefined {
  if (on === undefined) return undefined;
  const at = Date.parse(on);
  let newest: TrackerComment | undefined;
  for (const comment of comments) {
    if (!comment.trusted || isRunLine(comment.body)) continue;
    const time = Date.parse(touchedAt(comment));
    if (time < at - 600_000 || time > at + 1_000) continue;
    if (newest === undefined || time >= Date.parse(touchedAt(newest))) newest = comment;
  }
  return newest?.url;
}
function readOne(ports: JobPassPorts, issue: BoardIssue): Op<KeptFacts, TrackerError> {
  return op<{ errors: TrackerError }>('questions-read')(async (ctx) => {
    const tracker = mayOf(ports.tracker);
    const comments = await ctx.use(tracker.comments(issue.number));
    const facts = questionFactsOf(comments);
    const times = await ctx.use(tracker.labelTimes(issue.number, OWNER_LABEL));
    const off = times.off === undefined ? -Infinity : Date.parse(times.off);
    const asks = facts.asks.filter((ask) => Date.parse(ask.at) > off);
    const verdict = freeVerdictOf(inputOf(issue, comments, times, ports));
    const open = asksLeftOf(comments, off);
    const ended = newestEndOf(comments);
    const line = {
      ...factsOf({ issue, asks, open, facts, times, verdict, ended }),
      ...modelFactsOf({ issue, comments, facts, asks, open, off }),
    };
    if (asks.length !== 0 || open.length !== 0) return line;
    const reason = reasonOf(comments, times.on);
    return reason === undefined ? line : { ...line, said: `${line.said}\n${reason}` };
  });
}

function keptFacts(
  ports: JobPassPorts,
  issue: BoardIssue,
  held: KeptWait | undefined,
): KeptFacts | undefined {
  if (held?.facts.model === undefined || issue.updatedAt !== held.u) return undefined;
  const { again } = held.facts;
  if (again === 'free' && ports.setup.may('take-wait-off')) return undefined;
  if (again === 'right' && ports.setup.may('take-settled-wait-off')) return undefined;
  if (typeof again === 'number' && ports.clock.now() >= again) return undefined;
  return held.facts;
}
function stateOf(pull: PullSnapshot): string | undefined {
  if (pull.mergeable === 'false' || pull.mergeState === 'dirty') return 'it conflicts with main';
  if (pull.mergeState !== 'clean') return MERGE_WORDS.get(pull.mergeState) ?? NOT_KNOWN;
  return ['true', 'MERGEABLE'].includes(pull.mergeable) ? undefined : NOT_KNOWN;
}
function reasonsOf(pull: PullSnapshot, sha: string | undefined): readonly string[] {
  const reasons: string[] = [];
  if (pull.state !== 'open') reasons.push('it is closed');
  if (pull.draft) reasons.push('it is a draft');
  if (sha === undefined) reasons.push('the marker has no valid head');
  else if (sha !== pull.headSha) reasons.push('it has a newer head');
  const state = stateOf(pull);
  if (state !== undefined) reasons.push(state);
  const failed = pull.checks
    .filter((c) => c.status.toLowerCase() === 'failure')
    .slice(0, CHECKS_MAX);
  if (failed.length > 0) reasons.push(`failed checks: ${failed.map((c) => c.name).join(', ')}`);
  return reasons;
}
function mergeSaid(
  ports: JobPassPorts,
  board: WaitBoard,
  n: number,
  sha: string | undefined,
): Op<string> {
  return op('questions-merge')(async (ctx) => {
    const branch = `issue-${String(n)}`;
    const pr = board.pulls.find((p) => p.branch === branch && p.trusted && p.sameRepository);
    if (pr === undefined) return 'it has no open pull request';
    const text = `PR #${String(pr.number)}`;
    const read = await ctx.use(attempt(mayOf(ports.tracker).pull(pr.number)));
    if (read.kind !== 'ok') return `${text} was not read in this pass`;
    const pull = read.value;
    if (
      !pull.trusted ||
      pull.headRepository.toLowerCase() !== ports.setup.repository.toLowerCase() ||
      pull.branch !== branch
    )
      return 'it has no open pull request';
    const reasons = reasonsOf(pull, sha);
    return reasons.length === 0
      ? `${text} is ready for your merge`
      : `${text} is not ready for your merge: ${reasons.join(', ')}`;
  });
}

function namedSaid(
  ports: JobPassPorts,
  named: NamedQuestion,
): Op<Pick<WaitFacts, 'part' | 'said'>> {
  return op('questions-named')(async (ctx) => {
    const text = namedText(named);
    const read = await ctx.use(attempt(mayOf(ports.tracker).comments(Number(named.issue))));
    if (read.kind !== 'ok')
      return { part: 'Questions', said: `${text}, which was not read in this pass` };
    const isIt = ({ id }: AskFacts): boolean => id === named.id;
    if (openQuestionsOf(read.value).some(isIt)) return { part: 'Questions', said: text };
    return questionFactsOf(read.value).asks.some(isIt)
      ? {
          part: 'Answered, and the label stays',
          said: `Q${named.id} on #${named.issue} is answered`,
        }
      : { part: 'Questions', said: `${text}, where no such question stands` };
  });
}

function lineFacts(
  ports: JobPassPorts,
  board: WaitBoard,
  issue: BoardIssue,
  facts: KeptFacts,
): Op<Pick<WaitFacts, 'part' | 'said' | 'more' | 'title'>> {
  return op('questions-line')(async (ctx) => {
    const { part, more, title, sha, waitsFor } = facts;
    if (part === 'Questions' && waitsFor !== undefined) {
      return { more, title, ...(await ctx.use(namedSaid(ports, waitsFor))) };
    }
    if (part !== 'Merges') return { part, said: facts.said, more, title };
    const merge = await ctx.use(mergeSaid(ports, board, issue.number, sha));
    return { part, said: `${lineTitle(issue)}: ${merge}`, more, title };
  });
}

interface ReadFacts {
  readonly facts: KeptFacts;
  readonly isRead: boolean;
}

function readFacts(
  ports: JobPassPorts,
  issue: BoardIssue,
  held: KeptWait | undefined,
): Op<ReadFacts> {
  return op('questions-read-facts')(async (ctx) => {
    const tried = await ctx.use(attempt(readOne(ports, issue)));
    return tried.kind === 'ok'
      ? { facts: tried.value, isRead: true }
      : { facts: held?.facts ?? UNREAD, isRead: false };
  });
}

function keptAfter(
  { updatedAt }: BoardIssue,
  held: KeptWait | undefined,
  { facts, isRead }: ReadFacts,
): KeptWait | undefined {
  if (!isRead) return held;
  return updatedAt === undefined ? undefined : { u: updatedAt, facts };
}

function extra({ isRead, facts }: ReadFacts): Pick<WaitFacts, 'model' | 'cause'> {
  return {
    ...(isRead && facts.model !== undefined ? { model: facts.model } : {}),
    ...(facts.cause === undefined ? {} : { cause: facts.cause }),
  };
}
export function readWaits(
  ports: JobPassPorts,
  pass: JobPass,

  board: WaitBoard,
  stored: QuestionsStore,
): Op<WaitsRead> {
  return op('questions-waits')(async (ctx) => {
    const { repository, config } = ports.setup;
    const ready: number[] = [];
    const waits: WaitFacts[] = [];
    const kept: Record<string, KeptWait> = {};
    let complete = true;
    for (const issue of waitingOf(board, config.questionQueue)) {
      const key = String(issue.number);
      const held = stored.waits[key];
      const known = keptFacts(ports, issue, held);
      if (known === undefined && !pass.mayGoOn()) {
        complete = false;
        if (held !== undefined) kept[key] = held;
        continue;
      }
      const read =
        known === undefined
          ? await ctx.use(readFacts(ports, issue, held))
          : { facts: known, isRead: true };
      const { facts, isRead } = read;
      const entry = keptAfter(issue, held, read);
      if (entry !== undefined) kept[key] = entry;
      if (isRead && facts.again === 'free') ready.push(issue.number);
      const line = await ctx.use(lineFacts(ports, board, issue, facts));
      const url = `https://github.com/${repository}/issues/${key}`;
      const unread = !isRead && facts !== UNREAD;
      waits.push({
        number: issue.number,
        url,
        blocking: issue.blocking,
        ...line,
        unread,
        ...extra(read),
      });
    }
    return { waits, ready, kept, complete };
  });
}

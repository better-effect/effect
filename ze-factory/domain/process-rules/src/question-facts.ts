import type { TrackerComment } from '@better-effect/zf-model';
import { ANSWER_START, markerKeyOfLine } from './marker-keys.ts';
import { touchedAt } from './run-line.ts';

export interface NamedQuestion {
  readonly id: string;
  readonly issue: string;
}
export interface AskFacts {
  readonly text: string;
  readonly kind: 'question' | 'act' | 'merge';
  readonly at: string;
  readonly url: string;
  readonly title: string;
  readonly id: string | undefined;
  readonly never: string | undefined;
  readonly waitsFor?: NamedQuestion;
}
export interface ReplyFacts {
  readonly commentId: number;
  readonly kind: 'answer' | 'settled';
  readonly at: string;
  readonly url: string;
  readonly body: string;
  readonly edited: boolean;
}
export interface QuestionFacts {
  readonly asks: readonly AskFacts[];
  readonly replies: readonly ReplyFacts[];
}
const REFUSED: Readonly<RegExp> = Object.freeze(
  /^QUESTION: the tracker refused a write of run \S+ /u,
);
const NEVER_LINE = Object.freeze(/(?<![a-z0-9])Never[*_]*\s*:[*_]*[ \t]*(.*)/iu);
const PERSON_ACT = Object.freeze(/(?<![a-z0-9-])person[- ]acts(?![a-z0-9-])/iu);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(`{3,}|~{3,})(.*)$/u);
const NEEDS_HUMAN: Readonly<RegExp> = Object.freeze(
  /^NEEDS-HUMAN(?! (?:escalation|stage-conflict|hold|push-content-refused)\b)/u,
);
const ISSUE_ID: Readonly<RegExp> = Object.freeze(/(?<!\w|\/)#(\d+)\b/u);
const URL_ISSUE: Readonly<RegExp> = Object.freeze(/\/(?:issues|pull)\/(\d+)#/u);
const LABEL_GONE = '`wait:owner` is removed.';
const QUOTES_OTHERS: Readonly<RegExp> = Object.freeze(/^(?:VERDICT|(?:PLAN|RED|GREEN) READY)\b/u);
const HEAD_LINES = 6;

const linesOf = (body: string): readonly string[] => body.split(/\r?\n/u);

const FIRST_ID = Object.freeze(/(?<![\w#-])Q(\d+)(?![\w-])/u);
const HEADING = Object.freeze(/^(?:##\s+Q(\d+):|\*\*Q(\d+)[.:])/u);
const firstOf = (body: string): string => linesOf(body)[0]?.trim() ?? '';
function trustedOf(comments: readonly TrackerComment[]): readonly TrackerComment[] {
  return comments
    .filter((c) => c.trusted)
    .toSorted((a, b) => {
      const diff = Date.parse(touchedAt(a)) - Date.parse(touchedAt(b));
      return diff === 0 ? a.id - b.id : diff;
    });
}
export function questionProse(body: string): string {
  let fence: string | undefined;
  return linesOf(body)
    .map((line) => {
      const match = FENCE.exec(line);
      const delimiter = match?.[1];
      if (fence === undefined) {
        if (delimiter === undefined) return line;
        fence = delimiter;
      } else if (delimiter?.startsWith(fence) === true && match?.[2]?.trim() === '') {
        fence = undefined;
      }
      return '|';
    })
    .join('\n');
}
export function neverOf(body: string): string | undefined {
  let first: string | undefined;
  let person = false;
  for (const line of plainLinesOf(body)) {
    if (PERSON_ACT.test(line)) person = true;
    const value = NEVER_LINE.exec(line)?.[1]
      ?.trim()
      .replace(/[*_]+$/u, '');
    if (value === undefined) continue;

    first ??= value === '' ? 'Never' : value;
  }
  return person && first !== undefined ? 'person-acts' : first;
}
function headingOf(text: string): string | undefined {
  const heading = /^(?:#+\s+|\*\*)(.+?)(?:\*\*|$)/u.exec(text)?.[1];
  if (
    heading === undefined ||
    /^(?:Options|What blocks|In plain words|Recommendation|[\w ]+:)$/u.test(heading)
  )
    return undefined;
  return heading.replace(/^Q<n>:\s*/u, '');
}
function titleOf(body: string): string {
  const [first = '', ...lines] = linesOf(body).map((line) => line.trim());
  const question = first.replace(/^QUESTION:\s*/u, '').replace(/^Q<n>:\s*/u, '');
  if (first.startsWith('QUESTION:')) return question;
  const heading = headingOf(first);
  if (heading !== undefined) return heading;
  const explicit = lines.find((line) => line.startsWith('**Question:**'));
  if (explicit !== undefined) return explicit.replace(/^\*\*Question:\*\*\s*/u, '');
  const plain = lines.find(
    (line) => line !== '' && !line.startsWith('#') && !line.startsWith('**'),
  );
  return (
    lines.map(headingOf).find((title) => title !== undefined) ??
    plain?.replace(/^Q<n>:\s*/u, '') ??
    first
  );
}
function kindOf(first: string): AskFacts['kind'] | undefined {
  const key = markerKeyOfLine(first);
  if (REFUSED.test(first)) return 'act';
  if (key === 'question' || HEADING.test(first)) return 'question';
  if (key === 'ready-for-owner-merge') return 'merge';
  return key === 'needs-a-person' || key === 'models-disagree' ? 'act' : undefined;
}

const ownIssueOf = (url: string): string | undefined => URL_ISSUE.exec(url)?.[1];

function namedIn(body: string): NamedQuestion | undefined {
  const text = linesOf(body).slice(0, HEAD_LINES).join('\n');
  const id = NEEDS_HUMAN.test(text) ? FIRST_ID.exec(text)?.[1] : undefined;
  const issue = ISSUE_ID.exec(text)?.[1];
  return id === undefined || issue === undefined ? undefined : { id, issue };
}

function askOf(comment: TrackerComment): AskFacts | undefined {
  const { body, url } = comment;
  const first = firstOf(body);

  const kind = kindOf(first);
  if (kind === undefined) return undefined;
  const text = plainLinesOf(body).join('\n');
  const title = kind === 'question' ? titleOf(text) : first;
  const id =
    kind === 'question'
      ? FIRST_ID.exec(linesOf(text).slice(0, HEAD_LINES).join('\n'))?.[1]
      : undefined;
  const never = REFUSED.test(first) ? 'person-acts' : neverOf(body);
  const waitsFor = kind === 'act' ? namedIn(body) : undefined;
  const facts = { kind, at: touchedAt(comment), url, title, id, never, text };
  return waitsFor === undefined ? facts : { ...facts, waitsFor };
}

function asksOf(comment: TrackerComment): readonly AskFacts[] {
  const ask = askOf(comment);
  if (ask === undefined) return [];
  if (ask.kind !== 'question') return [ask];
  const numbered = new Map<string, AskFacts>();
  const lines = linesOf(ask.text);
  const starts = lines.flatMap((line, index) => (HEADING.test(line) ? [index] : []));
  for (const [i, start] of starts.entries()) {
    const heading = lines[start] ?? '';
    const id = FIRST_ID.exec(heading)?.[1];
    if (id === undefined) continue;
    const text = lines.slice(start, starts[i + 1]).join('\n');
    numbered.set(id, { ...ask, id, title: titleOf(heading), text });
  }
  if (numbered.size === 0) return [ask];
  if (ask.id !== undefined && !numbered.has(ask.id)) {
    const intro = lines.slice(0, starts[0]).join('\n');
    return [{ ...ask, text: intro }, ...numbered.values()];
  }
  return [...numbered.values()];
}

const isSettled = (body: string): boolean => firstOf(body).startsWith('SETTLED by ');

function isForOther({ body, url }: TrackerComment): boolean {
  const id = endedQuestionOf({ kind: isSettled(body) ? 'settled' : 'answer', body });
  if (id === undefined) return false;
  const on = new RegExp(String.raw`(?<!\w|#|-)Q${id}(?: [A-Z])? on #(\d+)\b`, 'u');
  const named = on.exec(firstOf(body).replaceAll('**', ''))?.[1];
  return named !== undefined && named !== ownIssueOf(url);
}

function replyOf(comment: TrackerComment): ReplyFacts | undefined {
  if (isForOther(comment)) return undefined;
  const { body, createdAt, url } = comment;
  const first = firstOf(body);
  const at = touchedAt(comment);

  const settled = isSettled(body);
  if (
    !settled &&
    !(
      ANSWER_START.test(first) && /^[^(]*\(\s*(?:Q\d+,\s*)?owner(?: desk)?\s*(?:,|\))/iu.test(first)
    )
  )
    return undefined;
  return {
    commentId: comment.id,
    kind: settled ? 'settled' : 'answer',
    body,
    url,
    at,
    edited: Date.parse(at) > Date.parse(createdAt),
  };
}
export function questionFactsOf(comments: readonly TrackerComment[]): QuestionFacts {
  const trusted = trustedOf(comments);
  return { asks: trusted.flatMap(asksOf), replies: trusted.flatMap((c) => replyOf(c) ?? []) };
}
function settledId(line: string): string | undefined {
  if (!line.includes(':')) return undefined;
  const text = line.slice(line.indexOf(':') + 1).trimStart();
  return (
    /^Q(\d+)(?![\w-])/u.exec(text)?.[1] ??
    /\bQ(\d+) needs no\b/u.exec(text)?.[1] ??
    /\boption \S+ of Q(\d+)(?![\w-])/iu.exec(text)?.[1]
  );
}
export function endedQuestionOf({
  kind,
  body,
}: Pick<ReplyFacts, 'kind' | 'body'>): string | undefined {
  const line = firstOf(body);
  if (kind === 'settled') return settledId(line);
  const start = line.indexOf(')') + 1;
  const separator = line.slice(start).search(/[.:;](?:\s|$)/u);
  const cut = separator === -1 ? line.length : start + separator;
  const head = line.slice(0, cut).replace(/;[^)]*\)/u, ')');
  return (
    FIRST_ID.exec(head)?.[1] ??
    /^(?:Owner decision )?(?:\*\*)?Q(\d+)(?![\w-])/u.exec(line.slice(cut + 1).trimStart())?.[1]
  );
}
function endedBy({ body }: TrackerComment): string | undefined {
  return endedQuestionOf({ kind: isSettled(body) ? 'settled' : 'answer', body });
}
function openAfter(
  comments: readonly TrackerComment[],
  replies: readonly ReplyFacts[],
  id: string,
  at: number,
): boolean {
  const pattern = new RegExp(String.raw`\b(?:Q${id} stays open|reopen Q${id})\b`, 'iu');
  const last = comments.findLast((c) => pattern.test(c.body));
  const since = Math.max(at, last === undefined ? 0 : Date.parse(touchedAt(last)));
  return !replies.some((r) => endedQuestionOf(r) === id && Date.parse(r.at) > since);
}
export function unansweredOf(
  ids: readonly string[],
  comments: readonly TrackerComment[],
): readonly string[] {
  const trusted = trustedOf(comments);
  const { replies } = questionFactsOf(comments);
  return ids.filter((id) => openAfter(trusted, replies, id, 0));
}
export function openQuestionsOf(comments: readonly TrackerComment[]): readonly AskFacts[] {
  const { asks, replies } = questionFactsOf(comments);
  const trusted = trustedOf(comments);
  return asks.filter(
    ({ id, at }) => id !== undefined && openAfter(trusted, replies, id, Date.parse(at)),
  );
}
interface End {
  readonly at: string;
  readonly id: string | undefined;
}

function endsOf(comments: readonly TrackerComment[]): readonly End[] {
  return trustedOf(comments)
    .filter((comment) => {
      const { body } = comment;
      const first = firstOf(body);
      const ends = ANSWER_START.test(first) || isSettled(body);
      const isGone = !QUOTES_OTHERS.test(first) && body.includes(LABEL_GONE);
      return (ends && !isForOther(comment)) || isGone;
    })
    .map((comment) => ({ at: touchedAt(comment), id: endedBy(comment) }));
}

export function newestEndOf(comments: readonly TrackerComment[]): string | undefined {
  return endsOf(comments).at(-1)?.at;
}

export function asksLeftOf(
  comments: readonly TrackerComment[],
  since: number,
): readonly AskFacts[] {
  const { asks } = questionFactsOf(comments);
  const ids = new Set(asks.map(({ id }) => id));
  const free = endsOf(comments).filter(({ id }) => id === undefined || !ids.has(id));
  const keyOf = ({ url, id }: AskFacts): string => `${url} ${id ?? ''}`;
  const numbered = new Set(openQuestionsOf(comments).map(keyOf));
  return asks.filter((ask) => {
    const { kind, id, at, url, waitsFor } = ask;
    if (id !== undefined) return numbered.has(keyOf(ask));
    if (kind === 'act')
      return Date.parse(at) > since && waitsFor?.issue !== (ownIssueOf(url) ?? '');
    return !free.some((end) => Date.parse(end.at) > Date.parse(at));
  });
}

export function gateNamedIn(title: string, gates: readonly string[]): string | undefined {
  return gates
    .toSorted((left, right) => right.length - left.length)

    .find((gate) => title.split(/[^\w-]+/u).includes(gate));
}

export interface IssueText {
  readonly title: string;
  readonly body: string;
}

interface Reference {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}
function references(text: string): readonly Reference[] {
  const question = /\b(?:Q(\d+)|(?:question\s+|Q[ -])(\d{3,}))\b/giu;
  const next = /\s*(?:(?:\/|and\b)\s*(\d+)|[,\-–—]\s*(\d{3,}))\b/iuy;
  const refs: Reference[] = [];
  for (const match of text.matchAll(question)) {
    const id = match[1] ?? match[2];
    if (id === undefined) continue;
    const end = match.index + match[0].length;
    refs.push({ id, start: match.index, end });
    next.lastIndex = end;
    for (let another = next.exec(text); another !== null; another = next.exec(text)) {
      const more = another[1] ?? another[2];
      if (more !== undefined)
        refs.push({ id: more, start: next.lastIndex - more.length, end: next.lastIndex });
    }
  }
  return refs;
}
export function numbersIn(text: string): readonly string[] {
  return [...new Set(references(text).map(({ id }) => id))];
}
export function plainLinesOf(body: string): readonly string[] {
  return linesOf(questionProse(body)).filter((line) => line !== '|');
}
const WAITING = Object.freeze(
  /\b(?:open|reopen|waits?|pending|left|later|asked|unanswered|undecided|unsettled|not\s+(?:answered|decided|settled))\b/iu,
);

function proseOf(line: string): string {
  const gone = /`wait:owner` is removed(?=[.,;]| and\b| from #)/gu;
  return line
    .replaceAll(gone, '')
    .replaceAll(/`+([^`\n]*)`+/gu, (_, content: string) =>
      content.includes('wait:owner') ? 'wait:owner' : '',
    );
}
function waits(line: string): boolean {
  return WAITING.test(line) || line.includes('?');
}
function ambiguousMarkup(line: string): boolean {
  if (line.includes('<!--')) return true;
  let opener: string | undefined;
  for (const [ticks] of line.matchAll(/`+/gu)) {
    if (opener === undefined) opener = ticks;
    else if (opener === ticks) opener = undefined;
  }
  return opener !== undefined;
}
function answerLines(body: string): readonly string[] {
  const result: string[] = [];
  let quoted = false;
  for (const line of plainLinesOf(body)) {
    if (ambiguousMarkup(line)) return [];
    if (/^\s*>/u.test(line)) quoted = true;
    if (line.trim() === '') quoted = false;
    if (!quoted && !/^(?: {4}| {0,3}\t)/u.test(line)) result.push(proseOf(line));
  }
  return result;
}
function waitingAnswer(body: string): boolean {
  const prose = plainLinesOf(body)
    .filter((line) => !/^\s*>/u.test(line))
    .map(proseOf);
  return waits(prose.join(' ').replaceAll(/[*_~]/gu, ''));
}
export function recordIn(body: string): string | undefined {
  const ids = new Set<string>();
  if (waitingAnswer(body)) return undefined;
  for (const text of answerLines(body)) {
    for (const record of text.matchAll(
      /(?:^\s*|(?<=[.!?]["”]?)\s+)Recorded as (DL-[1-9]\d*)\.(?=\s|$)/gu,
    )) {
      if (record[1] !== undefined) ids.add(record[1]);
    }
  }
  return ids.size === 1 ? [...ids][0] : undefined;
}
export function asksInBody({ body }: IssueText): boolean {
  const first = firstOf(body);
  return (
    (first.includes('?') && !/^Q\d+:/u.test(first)) ||
    HEADING.test(first) ||
    /^\s*(?:\*\*)?QUESTION\b/mu.test(body) ||
    neverOf(body) !== undefined
  );
}
function citation(text: string, ref: Reference): boolean {
  const after = text.slice(ref.end);
  if (/^(?:\.\d+|(?:-\d)?\s*(?:\/|\()\s*DL-\d+\b)/u.test(after)) return true;
  const before = text.slice(0, ref.start);
  return /[\w`)]\s+[([]\s*$/u.test(before) && /^\s*[)\]]/u.test(after);
}
function recordedLine(line: string, own: string, title: boolean, open: Set<string>): void {
  const text = line.replaceAll('**', '');
  const words = proseOf(text);
  const waiting = waits(words);
  const pending = WAITING.test(words);
  for (const ref of references(text)) {
    if (ref.id !== own) {
      if (waiting || !citation(text, ref)) open.add(ref.id);
    } else if (
      !title &&
      (pending || (words.includes('?') && /^(?:\.\d+|\s+part\b)/iu.test(text.slice(ref.end))))
    )
      open.add(own);
  }
}
function openingOf(issue: IssueText, recorded: string | undefined): Set<string> {
  const { title, body } = issue;
  if (recorded === undefined || asksInBody(issue))
    return new Set([...numbersIn(title), ...numbersIn(body)]);
  const open = new Set<string>();
  recordedLine(title, recorded, true, open);
  for (const line of linesOf(body)) recordedLine(line, recorded, false, open);
  return open;
}
export function openNumbersOf(
  issue: IssueText,
  comments: readonly TrackerComment[],
  recorded?: string,
): readonly string[] {
  const open = openingOf(issue, recorded);
  for (const c of trustedOf(comments)) {
    for (const id of numbersIn(c.body)) open.add(id);
    const reply = replyOf(c);
    if (reply?.kind !== 'answer' || waitingAnswer(c.body)) continue;
    const id = endedQuestionOf(reply);
    if (id !== undefined) open.delete(id);
  }
  return [...open];
}

interface Act {
  readonly line: string;
  readonly own: boolean;
  readonly unnamed: boolean;
}
function actsIn(text: string): Act[] {
  const act = /\b(?:needs[-\s]+(?:a\s+)?human|models\s+disagree|ready\s+for\s+owner)\b/giu;
  const found = [...text.matchAll(act)];
  return found.map((m) => ({
    line: m[0],
    own: found.length === 1 && /^MODELS\s+DISAGREE\b/iu.test(text.trimStart()),
    unnamed: false,
  }));
}
function namedCounts(comments: readonly TrackerComment[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of comments)
    for (const id of numbersIn(c.body)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}
export function openActsOf(
  issue: IssueText,
  comments: readonly TrackerComment[],
): readonly string[] {
  const own = new Set([...numbersIn(issue.title), ...numbersIn(issue.body)]);
  const trusted = trustedOf(comments);
  const counts = namedCounts(trusted);
  const acts = actsIn(issue.body);
  if (own.size === 0 && asksInBody(issue))
    acts.push({ line: firstOf(issue.body), own: false, unnamed: true });
  for (const c of trusted) {
    const reply = replyOf(c);
    if (reply?.kind === 'answer' && recordIn(c.body) !== undefined) {
      const id = endedQuestionOf(reply);
      const free = id === undefined || (!own.has(id) && counts.get(id) === 1);
      const at = acts.findIndex((act) =>
        act.unnamed ? id === undefined : free || (act.own && own.has(id)),
      );
      if (at >= 0) acts.splice(at, 1);
    }
    acts.push(...actsIn(c.body));
  }
  return acts.map((a) => a.line);
}
function personal(text: string): boolean {
  return (
    PERSON_ACT.test(text) ||
    /^ {0,3}#{1,6}\s+What a person\b/imu.test(text) ||
    REFUSED.test(firstOf(text))
  );
}
export function needsAct(issue: IssueText, comments: readonly TrackerComment[]): boolean {
  return personal(issue.body) || comments.some((c) => c.trusted && personal(c.body));
}

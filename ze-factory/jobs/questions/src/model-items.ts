import { createHash } from 'node:crypto';
import type { BoardIssue } from '@better-effect/zf-model';
import { isEventTitle, gateNamedIn } from '@better-effect/zf-process-rules';
import { PROTECTED } from './free-verdict.ts';
import { KINDS } from './options.ts';
import type { ModelItemKind, Pages } from './options.ts';
import type { WaitFacts } from './waits.ts';
import { wasAskedByJob } from './model-facts.ts';
import type { OpenQuestion } from './model-facts.ts';
import type { ModelStore, Quorum } from './model-store.ts';
export interface FoundItem {
  readonly issue: BoardIssue;
  readonly kind: ModelItemKind;
  readonly page: string;
  readonly key: string;
  readonly hash: string;
  readonly question?: OpenQuestion;
}
interface Input {
  readonly issues: readonly BoardIssue[];
  readonly waits: readonly WaitFacts[];
  readonly gates: readonly string[];
  readonly answers: ReadonlyMap<number, string>;
  readonly quorum: ReadonlyMap<number, Quorum>;
  readonly store: ModelStore;
  readonly pages: Pages;
  readonly now: number;
}
function itemKeyOf(kind: ModelItemKind, n: number, q?: OpenQuestion): string {
  return `${kind}:${String(n)}${q === undefined ? '' : `:Q${q.id}`}`;
}
function found(
  issue: BoardIssue,
  kind: ModelItemKind,
  page: string,
  reason: string,
  question?: OpenQuestion,
): FoundItem {
  const key = itemKeyOf(kind, issue.number, question);
  const hash = createHash('sha256')
    .update(JSON.stringify([issue.title, issue.body, reason]))
    .digest('hex');
  return { issue, kind, key, page, hash, ...(question === undefined ? {} : { question }) };
}
function allowed(issue: BoardIssue, question: OpenQuestion, store: ModelStore): boolean {
  return !question.isOwn && !wasAskedByJob(store.read, issue.number, question);
}
function unseen(entry: FoundItem, store: ModelStore): boolean {
  return store.read?.[entry.key] !== entry.hash && store.stuck?.[entry.key] !== entry.hash;
}
function routes(
  item: BoardIssue,
  wait: WaitFacts,
  page: string,
  store: ModelStore,
): readonly FoundItem[] {
  if (item.labels.includes('decided-by:models')) return [];
  return (wait.model?.questions ?? [])
    .filter((q) => !q.wasEnded && q.never === null && allowed(item, q, store))
    .map((q) => found(item, 'open-question', page, q.at, q));
}
function causeItems(issue: BoardIssue, wait: WaitFacts, input: Input): FoundItem[] {
  const { model } = wait;
  if (model === undefined || wait.unread === true) return [];
  const { pages, store, gates } = input;
  const entries: FoundItem[] = [];
  const first = model.questions[0];
  if (
    pages.cause !== undefined &&
    first !== undefined &&
    wait.cause === undefined &&
    gateNamedIn(wait.title, gates) === undefined &&
    allowed(issue, first, store)
  )
    entries.push(found(issue, 'cause', pages.cause, first.at, first));
  return entries;
}
function plainWait(issue: BoardIssue): boolean {
  return !isEventTitle(issue.title) && !issue.labels.some((l) => PROTECTED.includes(l));
}
function waiting(issue: BoardIssue, wait: WaitFacts, input: Input): readonly FoundItem[] {
  const { model } = wait;
  if (model === undefined || wait.unread === true) return [];
  const { pages, store } = input;
  const entries = causeItems(issue, wait, input);
  if (model.needsPerson || issue.labels.includes('system-change')) return entries;
  const page = pages['open-question'];
  if (page !== undefined) entries.push(...routes(issue, wait, page, store));
  if (pages['no-question'] !== undefined && !model.hasAsk && plainWait(issue))
    entries.push(found(issue, 'no-question', pages['no-question'], ''));
  return entries;
}
function other(issue: BoardIssue, input: Input): readonly FoundItem[] {
  if (issue.labels.includes('system-change')) return [];
  const { pages, answers, quorum, now } = input;
  const answer = answers.get(issue.number);
  if (answer !== undefined && pages.enforcement !== undefined)
    return [found(issue, 'enforcement', pages.enforcement, answer)];
  const marker = quorum.get(issue.number);
  if (
    pages.quorum === undefined ||
    marker === undefined ||
    marker.needsPerson ||
    now - marker.at < 3600000
  )
    return [];
  return [found(issue, 'quorum', pages.quorum, String(marker.id))];
}
function compare(a: FoundItem, b: FoundItem): number {
  const kind = KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind);
  if (kind !== 0) return kind;
  const age = Date.parse(a.issue.createdAt) - Date.parse(b.issue.createdAt);
  return age === 0 ? a.issue.number - b.issue.number : age;
}
export function eligibleItems(input: Input): readonly FoundItem[] {
  const waits = new Map(input.waits.map((w) => [w.number, w]));
  return input.issues
    .flatMap((issue) => {
      const w = waits.get(issue.number);
      return w === undefined ? other(issue, input) : waiting(issue, w, input);
    })
    .toSorted(compare);
}

export function modelItemsOf(input: Input): readonly FoundItem[] {
  const selected = new Set<string>();
  return eligibleItems(input).filter((item) => {
    const slot = itemKeyOf(item.kind, item.issue.number);
    if (selected.has(slot) || !unseen(item, input.store)) return false;
    selected.add(slot);
    return true;
  });
}

import type { OpenQuestion } from './model-facts.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { oneLineOf } from '@better-effect/zf-job-contract';
import type { JobPass, JobPassPorts, JobFault, PassPlan } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import { questionFactsOf, openQuestionsOf, touchedAt } from '@better-effect/zf-process-rules';
import { OWNER_LABEL } from './free-verdict.ts';
import { pagesOf } from './options.ts';
import { modelItemsOf, eligibleItems } from './model-items.ts';
import type { FoundItem } from './model-items.ts';
import { modelFactsOf, protectedText, hasOwnQuestion } from './model-facts.ts';
import { modelWorkOf, stuckNotice } from './model-tries.ts';
import type { QuestionsStore } from './store.ts';
import type { QueueNotice } from './queue-body.ts';
import { storeOf } from './store.ts';
import type { Quorum } from './model-store.ts';
import type { WaitFacts } from './waits.ts';
import { causesInUse } from './cause.ts';
import { ABOUT } from './model-about.ts';
export const ROUTE_RIGHT = 'route-questions';
interface Done {
  readonly waits: readonly WaitFacts[];
  readonly issues: readonly BoardIssue[];
  readonly answers: ReadonlyMap<number, string>;
  readonly summary: string;
}
export function localGatesOf(ports: JobPassPorts): readonly string[] {
  const { localGates } = ports.setup.config;
  return [...new Set([...(localGates?.red ?? []), ...(localGates?.green ?? [])])];
}
function quorumCandidate(issue: BoardIssue, now: number): boolean {
  return (
    issue.labels.includes('stage:decide') &&
    !issue.labels.includes(OWNER_LABEL) &&
    !issue.labels.includes('system-change') &&
    now - Date.parse(issue.createdAt) >= 86400000
  );
}
function quorumOf(
  issue: BoardIssue,
  comments: readonly TrackerComment[],
  store: QuestionsStore,
): Quorum {
  const latest = comments
    .filter((c) => c.trusted && c.body.startsWith('QUORUM '))
    .toSorted((a, b) => {
      const delta = Date.parse(touchedAt(b)) - Date.parse(touchedAt(a));
      return delta === 0 ? b.id - a.id : delta;
    })[0];
  return {
    u: issue.updatedAt ?? '',
    id: latest?.id ?? 0,
    at: latest === undefined ? 0 : Date.parse(touchedAt(latest)),
    needsPerson:
      protectedText(issue, comments, questionFactsOf(comments).asks) ||
      hasOwnQuestion(comments, issue.number, store.read),
  };
}
function freshQuorum(
  ports: JobPassPorts,
  pass: JobPass,
  issue: BoardIssue,
  store: QuestionsStore,
): Op<Quorum | undefined> {
  return op('quorum-standing')(async (ctx) => {
    const tracker = mayOf(ports.tracker);
    const standing = await ctx.use(attempt(tracker.issueStanding(issue.number)));
    if (standing.kind !== 'ok') return undefined;
    if (!standing.value.open || standing.value.reopened || !standing.value.trusted)
      return { u: issue.updatedAt ?? '', id: 0, at: 0, needsPerson: true };
    if (!pass.mayGoOn()) return undefined;
    const read = await ctx.use(attempt(tracker.comments(issue.number)));
    return read.kind === 'ok' ? quorumOf(issue, read.value, store) : undefined;
  });
}
function readQuorum(
  ports: JobPassPorts,
  pass: JobPass,
  issues: readonly BoardIssue[],
  store: QuestionsStore,
): Op<ReadonlyMap<number, Quorum>> {
  return op('questions-quorum')(async (ctx) => {
    const result = new Map<number, Quorum>();
    for (const issue of issues) {
      if (!quorumCandidate(issue, ports.clock.now())) continue;
      const saved = store.quorum?.[String(issue.number)];
      if (saved !== undefined && saved.u === issue.updatedAt) result.set(issue.number, saved);
      else {
        if (!pass.mayGoOn()) break;
        const current = await ctx.use(freshQuorum(ports, pass, issue, store));
        if (current) result.set(issue.number, current);
      }
    }
    return result;
  });
}
function answerTime(store: QuestionsStore, issue: BoardIssue): string | undefined {
  const decision = store.decisions?.[String(issue.number)];
  return decision?.missing === 'enforcement' && decision.u === issue.updatedAt
    ? decision.answeredAt
    : undefined;
}
export function currentStuck(
  ports: JobPassPorts,
  store: QuestionsStore,
  issues: readonly BoardIssue[],
  waits: readonly WaitFacts[],
): readonly QueueNotice[] {
  if (Object.keys(store.stuck ?? {}).length === 0) return [];
  const answers = new Map<number, string>();
  const quorum = new Map<number, Quorum>();
  const now = ports.clock.now();
  for (const issue of issues) {
    const key = String(issue.number);
    const marker = store.quorum?.[key];
    if (marker !== undefined && marker.u === issue.updatedAt && quorumCandidate(issue, now))
      quorum.set(issue.number, marker);
    const at = answerTime(store, issue);
    if (at !== undefined) answers.set(issue.number, at);
  }
  const eligible = eligibleItems({
    issues,
    waits,
    answers,
    quorum,
    now,
    store,
    gates: localGatesOf(ports),
    pages: pagesOf(ports.setup.options),
  });
  return stuckNotice(store, ports.setup.repository, eligible);
}
function confirmed(
  entry: FoundItem,
  question: OpenQuestion,
  comments: readonly TrackerComment[],
): string | undefined {
  const { issue } = entry;
  const facts = questionFactsOf(comments);
  const open = openQuestionsOf(comments);
  const { off } = question;
  const asks = facts.asks.filter((a) => Date.parse(a.at) > off);
  const { model, cause } = modelFactsOf({ issue, comments, facts, asks, open, off });
  const current = model.questions.find((q) => q.id === question.id);
  if (current === undefined || current.isOwn) return undefined;
  if (entry.kind === 'open-question' && (current.wasEnded || model.needsPerson)) return undefined;
  if (entry.kind === 'cause' && cause !== undefined) return undefined;
  const latest = open.findLast((q) => q.id === question.id);
  if (latest?.at !== question.at) return undefined;
  return oneLineOf(latest.text, 2000);
}
function inputOf({ issue, kind, page, question }: FoundItem, text: string): object {
  return {
    kind,
    page,
    number: issue.number,
    labels: issue.labels,
    title: oneLineOf(issue.title, 256),
    question: question === undefined ? null : `Q${question.id}`,
    text,
    never: question?.never == null ? null : oneLineOf(question.never, 2000),
    updatedAt: issue.updatedAt ?? null,
  };
}
function prepareItems(
  ports: JobPassPorts,
  pass: JobPass,
  work: readonly FoundItem[],
): Op<{ readonly items: readonly object[]; readonly hashes: Readonly<Record<string, string>> }> {
  return op('questions-model-items')(async (ctx) => {
    const items: object[] = [];
    const hashes: Record<string, string> = {};
    for (const entry of work) {
      if (!pass.mayGoOn()) break;
      let text = '';
      if (entry.question !== undefined) {
        const read = await ctx.use(attempt(ports.tracker.comments(entry.issue.number)));
        if (read.kind !== 'ok') continue;
        const latest = confirmed(entry, entry.question, read.value);
        if (latest === undefined) continue;
        text = latest;
      }
      items.push(inputOf(entry, text));
      hashes[entry.key] = entry.hash;
    }
    return { items, hashes };
  });
}
export function askModel(ports: JobPassPorts, pass: JobPass, done: Done): Op<PassPlan, JobFault> {
  return op<{ errors: JobFault }>('questions-model')(async (ctx): Promise<PassPlan> => {
    const { issues, waits, answers, summary } = done;
    const pages = pagesOf(ports.setup.options);
    if (!pass.mayGoOn() || Object.keys(pages).length === 0) return { kind: 'done', summary };
    const gates = localGatesOf(ports);
    const store = storeOf(await ctx.use(ports.store.read()));
    const quorum = await ctx.use(
      readQuorum(ports, pass, pages.quorum === undefined ? [] : issues, store),
    );
    const available = modelItemsOf({
      issues,
      waits,
      gates,
      answers,
      quorum,
      store,
      pages,
      now: ports.clock.now(),
    });
    const work = ports.setup.may(ROUTE_RIGHT) ? modelWorkOf(available, store) : [];
    const { items, hashes } = await ctx.use(prepareItems(ports, pass, work));
    const next = { ...store, quorum: Object.fromEntries(quorum) };
    if (items.length === 0 || !pass.mayGoOn()) {
      await ctx.use(ports.store.write(next));
      return {
        kind: 'done',
        summary: `${summary}; ${String(available.length)} items wait for a model`,
      };
    }
    const sent = {
      runId: pass.runId,
      startedAt: pass.startedAt,
      endsAt: Date.parse(pass.endsAt),
      items: hashes,
    };
    await ctx.use(ports.store.write({ ...next, sent }));
    const titles = new Map(issues.map((i) => [i.number, i.title]));
    const causes = causesInUse(waits, gates, titles);
    return {
      kind: 'ask-model',
      inputs: [{ kind: 'file', name: 'questions.json', about: ABOUT, value: { items, causes } }],
    };
  });
}

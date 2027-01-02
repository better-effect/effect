import { SWEEP_LOG_WINDOW_MS } from '@better-effect/zf-model';
import { BOARD_CONFIG, GRAPH_FRESH_MS, PAGE_SIZE } from '../config.ts';
import { heldIssues, slotIssues } from '../model/marked.ts';
import { newestFirst } from '../model/order.ts';
import type { BoardComment, PullFacts } from '../model/types.ts';
import { mergeComments } from './answers.ts';
import type { GraphAnswer } from './answers.ts';
import { closesOf, graphWithClosing } from './graph.ts';
import { delayAfter, readKindOf } from './policy.ts';
import type { EtagMemory, ReadDeps, ReadFailure, ReaderMemory } from './types.ts';
import { NO_PAGE, pagesOf, wireOf } from './wire.ts';
import type { Page, Wire } from './wire.ts';

interface Gathered {
  readonly truncated: boolean;
  readonly kind: 'ok';
  readonly comments: readonly BoardComment[];
  readonly etag: EtagMemory | undefined;
  readonly graph: GraphAnswer | undefined;
  readonly sweepLog: number;
  readonly failure: ReadFailure | undefined;
}

function commentsURL(root: string, since: string, full: boolean): string {
  const direction = full ? 'desc' : 'asc';
  const query = { sort: 'updated', direction, since, per_page: String(PAGE_SIZE) };
  return `${root}/repos/${BOARD_CONFIG.repo}/issues/comments?${new URLSearchParams(query).toString()}`;
}

function sweepURL(root: string, sweepLog: number, now: number): string {
  const since = new Date(now - SWEEP_LOG_WINDOW_MS).toISOString();
  const query = new URLSearchParams({ since, per_page: String(PAGE_SIZE) }).toString();
  return `${root}/repos/${BOARD_CONFIG.repo}/issues/${String(sweepLog)}/comments?${query}`;
}

function numbersOf(
  comments: readonly BoardComment[],
  pulls: readonly PullFacts[],
  now: number,
): readonly number[] {
  const all = [...heldIssues(comments, now), ...slotIssues(comments), ...closesOf(pulls)];
  return [...new Set(all)].toSorted((a, b) => a - b);
}

function sinceOf(memory: ReaderMemory, full: boolean, now: number): string {
  const start = new Date(now - BOARD_CONFIG.storeWindowMs).toISOString();
  return full ? start : (newestFirst(memory.comments, (item) => item).at(0)?.updatedAt ?? start);
}

async function sweepPage(wire: Wire, full: boolean, sweepLog: number, now: number): Promise<Page> {
  return full ? pagesOf(wire, sweepURL(wire.root, sweepLog, now), undefined) : NO_PAGE;
}

function graphIsFresh(memory: ReaderMemory, page: Page, full: boolean, now: number): boolean {
  if (full || page.kind !== 'ok' || !page.notModified) return false;
  return memory.lastGraphAt !== undefined && now - memory.lastGraphAt < GRAPH_FRESH_MS;
}

type OkPage = Extract<Page, { readonly kind: 'ok' }>;

async function graphStage(
  wire: Wire,
  memory: ReaderMemory,
  page: OkPage,
  kept: Gathered,
  full: boolean,
  now: number,
): Promise<Gathered> {
  const held = full ? [] : memory.comments;
  const known = mergeComments(held, page.comments, memory.sweepLog, now);
  const graph = await graphWithClosing(wire, numbersOf(known, memory.pulls, now), now);
  if (graph.kind !== 'ok') return { ...kept, failure: graph };
  const sweepLog = graph.sweepLog ?? memory.sweepLog;
  const sweep = await sweepPage(wire, full, sweepLog, now);
  if (sweep.kind !== 'ok') return { ...kept, graph, sweepLog, failure: sweep };
  const merged = mergeComments(held, [...page.comments, ...sweep.comments], sweepLog, now);
  return { ...kept, comments: merged, graph, sweepLog };
}

async function gather(
  wire: Wire,
  memory: ReaderMemory,
  full: boolean,
  now: number,
): Promise<Gathered | ReadFailure> {
  const url = commentsURL(wire.root, sinceOf(memory, full, now), full);
  const tag = !full && memory.etag?.url === url ? memory.etag.etag : undefined;
  const page = await pagesOf(wire, url, tag);
  if (page.kind !== 'ok') return page;
  const etag = page.etag === undefined ? undefined : { url, etag: page.etag };
  const comments = mergeComments(memory.comments, page.comments, memory.sweepLog, now);
  const kept: Gathered = {
    truncated: page.next !== undefined || (!full && memory.truncated === true),
    kind: 'ok',
    comments,
    etag,
    graph: undefined,
    sweepLog: memory.sweepLog,
    failure: undefined,
  };
  if (graphIsFresh(memory, page, full, now)) return kept;
  return graphStage(wire, memory, page, kept, full, now);
}

function failedAt(memory: ReaderMemory, failure: ReadFailure): ReaderMemory {
  const status = { ...memory.status, failure, failures: memory.status.failures + 1 };
  return { ...memory, status };
}

function graphPartOf(
  memory: ReaderMemory,
  graph: GraphAnswer | undefined,
  now: number,
): Pick<
  ReaderMemory,
  'pulls' | 'issues' | 'questionsWaiting' | 'pullsTotal' | 'lastGraphAt' | 'flow'
> {
  if (graph === undefined) {
    const { pulls, issues, questionsWaiting, pullsTotal, lastGraphAt } = memory;
    return {
      pulls,
      issues,
      questionsWaiting,
      pullsTotal,
      lastGraphAt,
      ...(memory.flow ? { flow: memory.flow } : {}),
    };
  }
  const { pulls, issues, questionsWaiting } = graph;
  return {
    pulls,
    issues,
    questionsWaiting,
    ...(graph.flow ? { flow: graph.flow } : {}),
    pullsTotal: graph.pullsTotal ?? pulls.length,
    lastGraphAt: now,
  };
}

function gatheredAt(memory: ReaderMemory, got: Gathered, full: boolean, now: number): ReaderMemory {
  const { failure } = got;
  const status =
    failure === undefined
      ? { ...memory.status, lastOkAt: now, failure, failures: 0 }
      : failedAt(memory, failure).status;
  return {
    ...graphPartOf(memory, got.graph, now),
    ...(got.truncated ? { truncated: true } : {}),
    comments: got.comments,
    sweepLog: got.sweepLog,
    etag: got.etag,
    lastFullAt: full ? now : memory.lastFullAt,
    status,
  };
}

export async function readOnce(deps: ReadDeps, memory: ReaderMemory): Promise<ReaderMemory> {
  const now = deps.now();
  const wire = wireOf(deps, now, memory.status.limit);
  const full = readKindOf(memory, now) === 'full';
  const got = await gather(wire, memory, full, now);
  const next = got.kind === 'ok' ? gatheredAt(memory, got, full, now) : failedAt(memory, got);
  const status = { ...next.status, limit: wire.limit() };
  return { ...next, status: { ...status, nextAt: now + delayAfter({ ...next, status }, now) } };
}

import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts, JobPass, JobFault } from '@better-effect/zf-job-contract';
import { closesLineOf } from '@better-effect/tools-pick';
import { historyStage, STAGE_EVENT_KEYS, hasStageHistory } from '@better-effect/zf-claims';
import {
  ANSWER_START,
  holderOf,
  itemMarkersOf,
  parseMarker,
} from '@better-effect/zf-process-rules';
import { LEASE_MS, HOUR_MS, tried } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import { stagesOf } from './signs.ts';
import { isStage } from './runs.ts';
import { issueKey } from './hits.ts';
import type {
  Board,
  BoardIssue,
  BoardPull,
  TrackerComment,
  ItemSnapshot,
} from '@better-effect/zf-model';
import type { RecordEntry } from './store.ts';
import type { Walked } from './walk.ts';

export const RECORDS_PER_PASS = 30;
export interface StageInput {
  readonly snapshot: ItemSnapshot;
  readonly label: string;
  readonly now: number;
}
export interface RecordInput {
  readonly board: Board;
  readonly walked: Walked;
  readonly held: Readonly<Record<string, RecordEntry>>;
}
export interface Records {
  readonly records: Readonly<Record<string, RecordEntry>>;
  readonly differs: ReadonlyMap<number, string>;
  readonly unjudged: ReadonlySet<string>;
  readonly failed: number;
}
const known: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'plan-files-added': Object.freeze(['red', 'green']),
  'spec-changed': Object.freeze(['plan']),
  'plan-amendment': Object.freeze(['plan-review']),
  settled: Object.freeze(['plan']),
});
function localNotes(snapshot: ItemSnapshot) {
  const belongs = (note: TrackerComment) => {
    const target = /(?:^|\s)issue=#?(\d+)\b/u.exec(note.body.split('\n', 3).join('\n'))?.[1];
    return note.trusted && (target === undefined || Number(target) === snapshot.issue.number);
  };
  return {
    ...snapshot,
    issueComments: snapshot.issueComments.filter(belongs),
    pullComments: snapshot.pullComments.filter(belongs),
    pull: snapshot.pull
      ? { ...snapshot.pull, reviews: snapshot.pull.reviews.filter((r) => r.trusted) }
      : undefined,
  };
}
function lastChange(snapshot: ItemSnapshot) {
  const reviews = (snapshot.pull?.reviews ?? []).map(({ submittedAt: at, ...review }) => ({
    ...review,
    createdAt: at,
    updatedAt: at,
  }));
  const pullComments = [...snapshot.pullComments, ...reviews];
  const markers = itemMarkersOf({ issueComments: snapshot.issueComments, pullComments });
  const event = markers.findLast((m) => STAGE_EVENT_KEYS.includes(m.key));
  const notes = [...snapshot.issueComments, ...pullComments];
  const other = markers.findLast((m) => !['trace', 'claim', 'released'].includes(m.key));
  const synced = notes
    .filter((n) => /^SYNC [^ ]+: /u.test(n.body))
    .map((n) => Date.parse(n.createdAt));
  const sync = Math.max(...synced);
  const eventTime = Date.parse(event?.createdAt ?? snapshot.issue.createdAt);
  const last = other === undefined ? -Infinity : Date.parse(other.createdAt);
  const key = sync > last ? 'spec-changed' : other?.key;
  const answers = notes
    .filter((n) => ANSWER_START.test(n.body))
    .map((n) => Date.parse(n.createdAt));
  const approval = markers.findLast((m) => m.key === 'verdict-approved');
  return {
    eventTime,
    notes,
    approvedAt: approval === undefined ? -Infinity : Date.parse(approval.createdAt),
    exception: Math.max(last, sync) > Math.max(eventTime, ...answers) ? key : undefined,
  };
}
function mergeWaitEnd(label: string, stage: string, approvedAt: number): number {
  return label === 'code-review' && stage === 'merge' ? approvedAt + HOUR_MS * 24 : -Infinity;
}
function dueAt(snapshot: ItemSnapshot, label: string, stage: string): number | null {
  if (stage === '' || stage === label) return null;
  if (
    label === 'plan' &&
    snapshot.blockers.some((b) => !b.open && b.labels.includes('kind:decision'))
  )
    return null;
  const { eventTime, notes, approvedAt, exception } = lastChange(snapshot);
  if (exception !== undefined && known[exception]?.includes(label)) return null;
  const since = lastAnswer(notes, eventTime);
  if (!Number.isFinite(since)) return null;
  return Math.max(since + HOUR_MS, mergeWaitEnd(label, stage, approvedAt));
}
function lastAnswer(notes: readonly TrackerComment[], eventTime: number): number {
  let since = eventTime;
  for (const note of notes) {
    if (
      /^(?:ANSWER \(|SETTLED by )/u.test(note.body) &&
      /\b(?:stage|state|step)[=:]/u.test(note.body)
    )
      since = Math.max(since, Date.parse(note.createdAt));
  }
  return since;
}
function stageOf(issue: BoardIssue | ItemSnapshot['issue']): string | undefined {
  const [label, ...rest] = stagesOf(issue.labels);
  return label !== undefined &&
    rest.length === 0 &&
    isStage(label) &&
    !issue.labels.includes('wait:owner')
    ? label
    : undefined;
}
function hasRef(refs: Iterable<string>, number: number): boolean {
  for (const ref of refs)
    if (/(?:^|\/)claim\/.+-\d+$/u.test(ref) && ref.endsWith(`-${String(number)}`)) return true;
  return false;
}
export function labelDiffers({ snapshot, label, now }: StageInput): boolean {
  const { issue, claimRefs } = snapshot;
  if (issue.state !== 'open' || stageOf(issue) !== label || hasRef(claimRefs, issue.number))
    return false;
  const notes = localNotes(snapshot);
  if (
    holderOf(
      notes.issueComments.flatMap((c) => parseMarker(c) ?? []),
      now,
      LEASE_MS,
    )
  )
    return false;
  const since = dueAt(notes, label, historyStage(notes) ?? '');
  return since !== null && now >= since;
}

interface Candidate {
  readonly issue: BoardIssue;
  readonly label: string;
  readonly pull: BoardPull | undefined;
  readonly previous: RecordEntry | undefined;
}
function associated(board: Board, number: number) {
  return board.pulls.filter(
    (p) =>
      (p.trusted || p.sameRepository) &&
      (p.branch === `issue-${String(number)}` || closesLineOf(p.body) === number),
  );
}
function validPull(pull: BoardPull, number: number): boolean {
  return pull.trusted && pull.sameRepository && closesLineOf(pull.body) === number;
}
function candidate(input: RecordInput, issue: BoardIssue, now: number): Candidate | undefined {
  const { board, walked, held } = input;
  const label = stageOf(issue);
  const record = walked.records.get(issue.number);
  if (
    label === undefined ||
    !record ||
    walked.unread.has(issue.number) ||
    hasRef(board.claimRefs, issue.number)
  )
    return undefined;
  if (record.claim && record.claim.until > now) return undefined;
  const [pull, ...rest] = associated(board, issue.number);
  if (rest.length > 0 || (pull && !validPull(pull, issue.number))) return undefined;
  return { issue, label, pull, previous: held[String(issue.number)] };
}
function pullStamp(pull: BoardPull | undefined): string {
  return pull ? `${String(pull.number)}:${pull.headSha}:${pull.updatedAt ?? ''}` : '';
}
function unchanged({ issue, label, pull, previous }: Candidate): boolean {
  return (
    previous !== undefined &&
    previous.updatedAt === issue.updatedAt &&
    previous.label === label &&
    (!pull || pull.updatedAt !== undefined) &&
    previous.pullUpdatedAt === pullStamp(pull)
  );
}
function fresh(entry: Candidate): boolean {
  const { issue, label, previous } = entry;
  return (
    unchanged(entry) &&
    previous?.retry !== true &&
    !(label === 'plan' && previous?.stage !== '' && previous?.stage !== label) &&
    !issue.labels.includes('priority:hotfix')
  );
}
function matchesPull(full: NonNullable<ItemSnapshot['pull']>, pull: BoardPull): boolean {
  return (
    full.number === pull.number &&
    full.state === 'open' &&
    full.headSha === pull.headSha &&
    full.trusted
  );
}
function readSnapshot(
  ports: JobPassPorts,
  pass: JobPass,
  entry: Candidate,
  knownNotes: readonly TrackerComment[] | undefined,
): Op<ItemSnapshot | undefined, JobFault> {
  return op<{ errors: JobFault }>('heal-stage-snapshot')(async (ctx) => {
    const { issue, label, pull } = entry;
    const tracker = mayOf(ports.tracker);
    const issueComments = knownNotes ?? (await ctx.use(tracker.comments(issue.number)));
    const snapshot: ItemSnapshot = {
      issue: { ...issue, state: 'open', restId: 0, url: '', assignees: [] },
      issueComments,
      pullComments: [],
      pull: undefined,
      readAt: ports.clock.now(),
      claimRefs: [],
      blockers: [],
    };
    if (!pass.mayGoOn()) return undefined;
    const blockers =
      label === 'plan' || issue.labels.includes('priority:hotfix')
        ? await ctx.use(tracker.dependencies(issue.number))
        : [];
    if (!pull || !hasStageHistory(issueComments)) return { ...snapshot, blockers };
    if (!pass.mayGoOn()) return undefined;
    const full = await ctx.use(tracker.pull(pull.number));
    if (!pass.mayGoOn() || !matchesPull(full, pull)) return undefined;
    const pullComments = await ctx.use(tracker.comments(pull.number));
    return { ...snapshot, blockers, pull: full, pullComments };
  });
}
function stamp(entry: Candidate, snapshot: ItemSnapshot): RecordEntry | undefined {
  const unjudged = entry.pull !== undefined && snapshot.pull === undefined;
  if (
    holderOf(
      snapshot.issueComments.flatMap((c) => parseMarker(c) ?? []),
      snapshot.readAt,
      LEASE_MS,
    )
  )
    return undefined;
  const notes = localNotes(snapshot);
  const stage = unjudged ? '' : (historyStage(notes) ?? '');
  return {
    stage,
    label: entry.label,
    checkedAt: snapshot.readAt,
    unjudged,
    since: dueAt(notes, entry.label, stage),
    updatedAt: entry.issue.updatedAt ?? '',
    pullUpdatedAt: pullStamp(entry.pull),
  };
}
function orderOf(a: Candidate, b: Candidate): number {
  if (unchanged(a) && unchanged(b))
    return (a.previous?.checkedAt ?? 0) - (b.previous?.checkedAt ?? 0);
  if (unchanged(a) !== unchanged(b)) return Number(unchanged(a)) - Number(unchanged(b));
  return newFirst(a, b);
}
function newFirst(a: Candidate, b: Candidate): number {
  const order = Number(a.previous !== undefined) - Number(b.previous !== undefined);
  return order !== 0
    ? order
    : Date.parse(b.issue.updatedAt ?? b.issue.createdAt) -
        Date.parse(a.issue.updatedAt ?? a.issue.createdAt);
}
function missedRecord(entry: Candidate, checkedAt: number): RecordEntry {
  return {
    stage: '',
    label: entry.label,
    since: null,
    unjudged: true,
    retry: true,
    checkedAt,
    updatedAt: entry.issue.updatedAt ?? '',
    pullUpdatedAt: pullStamp(entry.pull),
  };
}
function recorded(
  entry: Candidate,
  snapshot: ItemSnapshot | undefined,
  checkedAt: number,
): RecordEntry {
  const result = snapshot === undefined ? undefined : stamp(entry, snapshot);
  return result === undefined ? missedRecord(entry, checkedAt) : { ...result, checkedAt };
}
export function readRecords(
  ports: JobPassPorts,
  pass: JobPass,
  input: RecordInput,
): Op<Records, JobFault> {
  return op<{ errors: JobFault }>('heal-records')(async (ctx) => {
    const now = ports.clock.now();
    const records: Record<string, RecordEntry> = {};
    const differs = new Map<number, string>();
    const unjudged = new Set<string>();
    const stale: Candidate[] = [];
    const count = (number: number, record: RecordEntry | undefined) => {
      if (record === undefined) return;
      records[String(number)] = record;
      if (record.unjudged === true || (record.since !== null && record.since > now)) return;
      unjudged.delete(issueKey(number));
      if (record.since !== null && record.stage !== record.label)
        differs.set(number, `${record.label} label, ${record.stage} record`);
    };
    for (const issue of input.walked.set) {
      unjudged.add(issueKey(issue.number));
      const previous = input.held[String(issue.number)];
      if (previous) records[String(issue.number)] = previous;
      const entry = candidate(input, issue, now);
      if (!entry) continue;
      if (fresh(entry)) count(issue.number, previous);
      else stale.push(entry);
    }
    let failed = 0;
    let checkedAt = Math.max(now, ...Object.values(input.held).map((r) => r.checkedAt ?? 0));
    for (const entry of stale.toSorted(orderOf).slice(0, RECORDS_PER_PASS)) {
      if (!pass.mayGoOn()) break;
      const { number } = entry.issue;
      const read = await ctx.use(
        tried(readSnapshot(ports, pass, entry, input.walked.comments.get(number))),
      );
      if (!pass.mayGoOn()) break;
      const snapshot = read.ok ? read.value : undefined;
      if (snapshot === undefined) failed++;
      count(number, recorded(entry, snapshot, ++checkedAt));
    }
    return { records, differs, unjudged, failed };
  });
}

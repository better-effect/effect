import { fieldsOf, firstLineOf } from '@better-effect/zf-model';
import type { ItemSnapshot, TrackerComment } from '@better-effect/zf-model';
import { markerKeyOfLine } from './marker-keys.ts';

export interface FindingEvent {
  readonly url: string;
  readonly line: string;
  readonly actor: string;
  readonly revision: string;
}
export interface Finding {
  readonly id: string;
  readonly stage: string;
  readonly severity: 'critical' | 'minor';
  readonly status: string;
  readonly events: readonly FindingEvent[];
}
export interface FindingHistory {
  readonly records: readonly Finding[];
  readonly minorPass: string | undefined;
  readonly legacy: readonly string[];
  readonly gaps: readonly string[];
}
interface Source {
  readonly role: 'review' | 'author';
  readonly actor: string;
  readonly stage: string;
  readonly revision: string;
}
interface Ledger {
  readonly records: Map<string, Finding>;
  readonly legacy: string[];
  readonly gaps: string[];
  minorPass: string | undefined;
}
const REPORT = Object.freeze(/^FINDING (#\d+\/F[1-9]\d*) (critical|minor) \| (.+) \| (.+)$/u);
const PROPOSE = Object.freeze(
  /^PROPOSE (#\d+\/F[1-9]\d*) (repair|dismiss|duplicate|independent|advisory|dispute) \| (.+)$/u,
);
const VERIFY = Object.freeze(
  /^VERIFY (#\d+\/F[1-9]\d*) (resolved|dismissed|duplicate|independent|advisory|reopened|linked) \| (.+)$/u,
);
const LEGACY = Object.freeze(/^\[(?:fix(?::[^\]]+)?|note|decision|follow-up #\d+)\]/u);

function reviewer(lines: readonly string[]): Source | undefined {
  const fields = fieldsOf((lines[2] ?? '').split(/\s+/u));
  const actor = fields.get('reviewer');
  const stage = fields.get('stage');
  if (
    actor === undefined ||
    stage === undefined ||
    !['plan-review', 'red-review', 'code-review'].includes(stage)
  )
    return undefined;
  return { role: 'review', actor, stage, revision: fields.get('sha') ?? '-' };
}
function source(lines: readonly string[]): Source | undefined {
  const first = firstLineOf(lines[0] ?? '');
  const key = markerKeyOfLine(first);
  if (key === 'verdict-approved' || key === 'verdict-changes-requested') {
    return reviewer(lines);
  }
  if (key !== 'plan-ready' && key !== 'tests-ready' && key !== 'implementation-ready')
    return undefined;
  const fields = fieldsOf(first.split(/\s+/u));
  return {
    role: 'author',
    actor: fields.get('worker') ?? fields.get('planner') ?? '',
    stage: key,
    revision: fields.get('sha') ?? '-',
  };
}

export function visibleLines(body: string): string[] {
  const lines: string[] = [];
  let fence = '';
  for (const line of body.split(/\r?\n/u)) {
    if (fence !== '') {
      if (line.trimStart().startsWith(fence) && line.trim().replaceAll(fence.charAt(0), '') === '')
        fence = '';
    } else {
      const delimiter = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
      if (delimiter === undefined) lines.push(line);
      else fence = delimiter;
    }
  }
  return lines;
}

function verified(previous: Finding, status: string, event: FindingEvent): boolean {
  if (status === 'reopened' || status === 'resolved' || status === 'dismissed') return true;
  if (previous.severity === 'critical') return false;
  if (status === previous.status) return true;
  if (status === 'linked')
    return previous.status === 'independent' && /\| .*#\d+/u.test(event.line);
  const last = previous.events.at(-1);
  return (
    last !== undefined &&
    last.actor !== event.actor &&
    last.line.startsWith(`PROPOSE ${previous.id} ${status} |`)
  );
}

function malformed(who: Source, line: string, prefix: string): boolean {
  if (line.startsWith('MINOR PASS')) return true;
  const tags = who.role === 'author' ? ['PROPOSE'] : ['FINDING', 'VERIFY'];
  return tags.some((tag) => line.startsWith(`${tag} ${prefix}`));
}
function apply(ledger: Ledger, who: Source, event: FindingEvent, prefix: string): void {
  const { line, url } = event;
  if (/^MINOR PASS \| \S/u.test(line)) {
    if (who.stage === 'implementation-ready') ledger.minorPass ??= url;
    else ledger.gaps.push(url);
    return;
  }
  const match =
    who.role === 'author' ? PROPOSE.exec(line) : (REPORT.exec(line) ?? VERIFY.exec(line));
  if (!match) {
    if (malformed(who, line, prefix)) ledger.gaps.push(url);
    return;
  }
  const id = String(match[1]);
  const action = String(match[2]);
  if (!id.startsWith(prefix)) return;
  record(ledger, who, event, id, action);
}

function initialStatus(ledger: Ledger, action: string): string {
  return ledger.minorPass !== undefined && action === 'minor' ? 'advisory' : 'open';
}

function record(
  ledger: Ledger,
  who: Source,
  event: FindingEvent,
  id: string,
  action: string,
): void {
  const { line, url } = event;
  const previous = ledger.records.get(id);
  if (action === 'critical' || action === 'minor') {
    if (previous === undefined)
      ledger.records.set(id, {
        id,
        stage: who.stage,
        severity: action,
        status: initialStatus(ledger, action),
        events: [event],
      });
    else if (previous.events[0]?.line !== line) {
      ledger.gaps.push(url);
      ledger.records.set(id, {
        ...previous,
        severity: action === 'critical' ? action : previous.severity,
        status: 'reopened',
        events: [...previous.events, event],
      });
    }
    return;
  }
  if (previous === undefined || !allowed(previous, who, event, action)) {
    ledger.gaps.push(url);
    return;
  }
  const status = who.role === 'author' ? 'pending' : action;
  ledger.records.set(id, { ...previous, status, events: [...previous.events, event] });
}

function allowed(previous: Finding, who: Source, event: FindingEvent, action: string): boolean {
  if (who.role === 'author') return true;
  if (
    previous.events.at(-1)?.line.startsWith('PROPOSE ') === true &&
    previous.events.at(-1)?.actor === event.actor
  )
    return false;
  return verified(previous, action, event);
}

interface Located extends TrackerComment {
  readonly onPull: boolean;
}
function wrongPlace(who: Source, comment: Located): boolean {
  return comment.onPull !== (who.role === 'review' && who.stage !== 'plan-review');
}
function collect(ledger: Ledger, comment: Located, prefix: string): void {
  const lines = visibleLines(comment.body);
  const who = source(comment.body.split(/\r?\n/u));
  if (!who) {
    if (comment.body.startsWith('VERDICT:')) ledger.legacy.push(comment.url);
    return;
  }
  if (wrongPlace(who, comment)) {
    if (lines.some((line) => /^(?:FINDING |PROPOSE |VERIFY |MINOR PASS )/u.test(line)))
      ledger.gaps.push(comment.url);
    else if (who.role === 'review') ledger.legacy.push(comment.url);
    return;
  }
  if (isLegacy(who, lines)) ledger.legacy.push(comment.url);
  dispatch(ledger, comment, who, lines, prefix);
}
function isLegacy(who: Source, lines: readonly string[]): boolean {
  return (
    who.role === 'review' &&
    lines.some((line) => LEGACY.test(line)) &&
    !lines.some((line) => REPORT.test(line))
  );
}
function dispatch(
  ledger: Ledger,
  comment: TrackerComment,
  who: Source,
  lines: readonly string[],
  prefix: string,
) {
  for (const line of lines)
    apply(
      ledger,
      who,
      { line, url: comment.url, actor: who.actor, revision: who.revision },
      prefix,
    );
}

export function findingsOf(snapshot: ItemSnapshot): FindingHistory {
  const history = threadFindings(snapshot.issue.number, snapshot);
  const legacy = [...history.legacy];
  for (const review of snapshot.pull?.reviews ?? []) {
    if (review.trusted && review.body.startsWith('VERDICT:')) legacy.push(review.url);
  }
  return { ...history, legacy };
}
type Conversations = Pick<ItemSnapshot, 'issueComments' | 'pullComments'>;
export function threadFindings(issue: number, snapshot: Conversations): FindingHistory {
  const ledger: Ledger = { records: new Map(), minorPass: undefined, gaps: [], legacy: [] };
  for (const comment of orderedComments(snapshot)) collect(ledger, comment, `#${String(issue)}/F`);
  return { ...ledger, records: [...ledger.records.values()] };
}

function orderedComments(snapshot: Conversations) {
  const comments = new Map<number, Located>();
  const issue = snapshot.issueComments.map((comment) => ({ ...comment, onPull: false }));
  const pull = snapshot.pullComments.map((comment) => ({ ...comment, onPull: true }));
  for (const comment of [...issue, ...pull]) {
    if (!comment.trusted) continue;
    const old = comments.get(comment.id);
    if (!old || comment.updatedAt > old.updatedAt) comments.set(comment.id, comment);
  }
  const ordered = [...comments.values()].toSorted((a, b) =>
    a.createdAt === b.createdAt ? a.id - b.id : a.createdAt.localeCompare(b.createdAt),
  );
  return ordered;
}

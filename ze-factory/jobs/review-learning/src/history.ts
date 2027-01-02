import { visibleFindingLines } from '@better-effect/zf-process-rules';
import { createHash } from 'node:crypto';
import type { TrackerComment } from '@better-effect/zf-model';

export interface Evidence {
  readonly source: number;
  readonly discovery?: true;
  readonly kind: 'filing' | 'finding' | 'context';
  readonly id: number;
  readonly url: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: string;
  readonly targets: readonly number[];
}
export function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function sourceOf(comment: TrackerComment, repository: string): number | undefined {
  const prefix = `https://github.com/${repository}/`;
  if (!comment.trusted || !comment.url.startsWith(prefix)) return undefined;
  const match = /^(?:issues|pull)\/([1-9]\d*)#issuecomment-([1-9]\d*)$/u.exec(
    comment.url.slice(prefix.length),
  );
  if (Number(match?.[2]) !== comment.id) return undefined;
  const source = Number(match?.[1]);
  return Number.isSafeInteger(source) ? source : undefined;
}
function targetsOf(first: string, source: number): number[] {
  if (!first.startsWith('Follow-up filed:')) return [];
  const targets = new Set<number>();
  let rest = first.slice('Follow-up filed:'.length).trimStart();
  while (rest.length > 0) {
    const hit = /^#([1-9]\d*)\b/u.exec(rest);
    if (!hit) break;
    const target = Number(hit[1]);
    if (Number.isSafeInteger(target) && target !== source) targets.add(target);
    rest = rest.slice(hit[0].length);
    const next = /^(?:\s*\([^()]*\))?(?:,\s*(?:and\s+)?|\s+and\s+|\s+)(?=#)/u.exec(rest);
    if (!next) break;
    rest = rest.slice(next[0].length);
  }
  return [...targets];
}
function findingLines(body: string): boolean {
  if (!/^(?:VERDICT:|PLAN READY|RED READY|GREEN READY)/u.test(body)) return false;
  const visible = visibleFindingLines(body).join('\n');
  return /^(?:FINDING|PROPOSE|VERIFY) #[1-9]\d*\/F[1-9]\d* /mu.test(visible);
}
export function evidenceOf(
  comments: readonly TrackerComment[],
  repository: string,
  threads: ReadonlySet<number> = new Set(),
): readonly Evidence[] {
  const direct = collect(comments, repository, threads);
  const touched = new Set(threads);
  for (const row of direct) {
    touched.add(row.source);
    for (const n of row.targets) touched.add(n);
  }
  return touched.size === threads.size ? direct : collect(comments, repository, touched);
}
function collect(
  comments: readonly TrackerComment[],
  repository: string,
  threads: ReadonlySet<number>,
): readonly Evidence[] {
  const latest = latestOf(comments);
  const rows: Evidence[] = [];
  for (const c of latest.values()) {
    const source = sourceOf(c, repository);
    if (source === undefined) continue;
    const targets = targetsOf(c.body.split(/\r?\n/u)[0] ?? '', source);
    const kind = kindOf(c, targets, threads.has(source));
    if (kind === undefined) continue;
    const { id, url, createdAt, updatedAt } = c;
    const discovery =
      kind === 'filing' ||
      (kind === 'finding' &&
        visibleFindingLines(c.body).some((l) => /^FINDING #[1-9]\d*\/F[1-9]\d* /u.test(l)));
    rows.push({
      ...(discovery ? { discovery: true as const } : {}),
      kind,
      source,
      id,
      url,
      createdAt,
      updatedAt,
      revision: digest(c.body),
      targets,
    });
  }
  return rows.toSorted((a, b) => a.id - b.id);
}
export function coverage(rows: readonly Evidence[]): string {
  const filings = rows.filter((row) => row.targets.length > 0);
  const targets = new Set(filings.flatMap((row) => row.targets));
  const sources = new Set(filings.map((row) => row.source));
  return `${String(filings.length)} filing comments, ${String(targets.size)} distinct targets, ${String(sources.size)} source threads, ${String(rows.filter((r) => r.kind === 'finding').length)} finding records`;
}

export function latestOf(comments: readonly TrackerComment[]): Map<number, TrackerComment> {
  const latest = new Map<number, TrackerComment>();
  for (const c of comments) {
    const prior = latest.get(c.id);
    if (!prior || Date.parse(c.updatedAt) >= Date.parse(prior.updatedAt)) latest.set(c.id, c);
  }
  return latest;
}

function kindOf(
  c: TrackerComment,
  targets: readonly number[],
  known: boolean,
): Evidence['kind'] | undefined {
  if (targets.length > 0) return 'filing';
  if (findingLines(c.body)) return 'finding';
  if (!known || /^(?:>|CLAIM\b|RELEASED\b|TRACE\b|JOB LEASE\b)/u.test(c.body)) return undefined;
  return 'context';
}

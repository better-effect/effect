import { LEASE_MS } from '@better-effect/zf-model';
import { STAGE_PREFIX, closedIssueOf, holderOf } from '@better-effect/zf-process-rules';
import { BOARD_CONFIG } from '../config.ts';
import { firstDiff, given, newestFirst, textOrder, timeOf } from './order.ts';
import type {
  IssueFacts,
  LabelMatch,
  MarkedComment,
  PullFacts,
  PullRow,
  StageRow,
} from './types.ts';

const VERDICT_CHECK = 'review/verdict';
export const BLOCKED_LABEL = 'blocked';
export const NO_STAGE = 'no stage';
const NONE = 'none';
const BY = ' by ';
export const STAGE_ORDER: readonly string[] = Object.freeze([
  'merge',
  'code-review',
  'green',
  'red-review',
  'red',
  'plan-review',
  'plan',
  'decide',
]);

function checksText(checks: PullFacts['checks']): string {
  const own = checks.filter((check) => check.name !== VERDICT_CHECK);
  const count = (state: string): number => own.filter((check) => check.state === state).length;
  if (count('failed') > 0) return `${String(count('failed'))} failed`;
  if (count('running') > 0) return `${String(count('running'))} run`;
  return own.length > 0 ? `${String(count('passed'))}/${String(own.length)} ok` : NONE;
}

function verdictText(verdict: string | undefined): string {
  if (verdict === undefined) return NONE;
  const at = verdict.indexOf(BY);
  return at < 0 ? verdict : verdict.slice(0, at);
}

function labelFacts(pull: PullFacts): Partial<PullRow> {
  const failed = pull.checks.filter(
    (check) => check.name !== VERDICT_CHECK && check.state === 'failed',
  ).length;
  const own = pull.labels.find((label) => label.startsWith(STAGE_PREFIX));
  return {
    ...given('failedChecks', failed > 0 ? failed : undefined),
    ...given('prStage', own?.slice(STAGE_PREFIX.length)),
  };
}

function matchOf(pullLabels: readonly string[], issueStage: string | undefined): LabelMatch {
  if (!pullLabels.some((label) => label.startsWith(STAGE_PREFIX))) return 'missing';
  return issueStage !== undefined && pullLabels.includes(issueStage) ? 'ok' : 'differs';
}

function markerFacts(entries: readonly MarkedComment[]): Partial<PullRow> {
  const newest = newestFirst(entries, (entry) => entry.comment).at(0);
  return given('markerAt', newest?.comment.updatedAt);
}

function rowOf(
  pull: PullFacts,
  issues: readonly IssueFacts[],
  marked: readonly MarkedComment[],
  now: number,
): PullRow {
  const closing = pull.closing.at(0);
  const issue = closing?.number ?? closedIssueOf(pull.body);
  const labels = closing?.labels ?? issues.find((found) => found.number === issue)?.labels ?? [];
  const stageLabel = labels.find((label) => label.startsWith(STAGE_PREFIX));
  const entries = marked.filter((entry) => entry.comment.issue === issue);
  const markers = entries.map((entry) => entry.marker);
  return {
    number: pull.number,
    title: pull.title,
    url: pull.url,
    author: pull.author,
    draft: pull.draft,
    ...given('issue', issue),
    stage: stageLabel?.slice(STAGE_PREFIX.length) ?? NO_STAGE,
    extra: [BOARD_CONFIG.waitLabel, BLOCKED_LABEL].filter((label) => labels.includes(label)),
    prLabel: matchOf(pull.labels, stageLabel),
    checks: checksText(pull.checks),
    verdict: verdictText(pull.verdict),
    ...given('heldBy', holderOf(markers, now, LEASE_MS)?.worker),
    updatedAt: pull.updatedAt,
    ...markerFacts(entries),
    ...labelFacts(pull),
  };
}

export function stageRank(row: PullRow): number {
  const rank = STAGE_ORDER.indexOf(row.stage);
  return rank < 0 ? STAGE_ORDER.length : rank;
}

export function pullRows(
  pulls: readonly PullFacts[],
  issues: readonly IssueFacts[],
  marked: readonly MarkedComment[],
  now: number,
): readonly PullRow[] {
  return pulls
    .map((pull) => rowOf(pull, issues, marked, now))
    .toSorted((a, b) =>
      firstDiff(
        stageRank(a) - stageRank(b),
        timeOf(a.updatedAt) - timeOf(b.updatedAt),
        a.number - b.number,
      ),
    );
}

function stageRowOf(stage: string, rows: readonly PullRow[]): StageRow {
  const oldest = rows
    .map((row) => row.updatedAt)
    .toSorted((a, b) => timeOf(a) - timeOf(b))
    .at(0);
  return {
    stage,
    open: rows.length,
    held: rows.filter((row) => row.heldBy !== undefined).length,
    failing: rows.filter((row) => (row.failedChecks ?? 0) > 0).length,
    ...given('oldest', oldest),
  };
}

export function stageRows(pulls: readonly PullRow[]): readonly StageRow[] {
  const known = [...STAGE_ORDER, NO_STAGE];
  const others = [...new Set(pulls.map((row) => row.stage))]
    .filter((stage) => !known.includes(stage))
    .toSorted(textOrder);
  return [...known, ...others].map((stage) =>
    stageRowOf(
      stage,
      pulls.filter((row) => row.stage === stage),
    ),
  );
}

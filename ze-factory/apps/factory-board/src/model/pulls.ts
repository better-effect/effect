import { notImplemented } from '@better-effect/kernel';
import { STAGE_PREFIX, closedIssueOf, holderOf } from '@better-effect/zf-process-rules';
import { BOARD_CONFIG } from '../config.ts';
import { firstDiff, given, timeOf } from './order.ts';
import type {
  IssueFacts,
  LabelMatch,
  MarkedComment,
  PullFacts,
  PullRow,
  StageRow,
} from './types.ts';

const VERDICT_CHECK = 'review/verdict';
const BLOCKED_LABEL = 'blocked';
const NO_STAGE = 'no stage';
const NONE = 'none';
const BY = ' by ';
const STAGE_RANK: readonly string[] = Object.freeze([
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

function matchOf(pullLabels: readonly string[], issueStage: string | undefined): LabelMatch {
  if (!pullLabels.some((label) => label.startsWith(STAGE_PREFIX))) return 'missing';
  return issueStage !== undefined && pullLabels.includes(issueStage) ? 'ok' : 'differs';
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
  const markers = marked
    .filter((entry) => entry.comment.issue === issue)
    .map((entry) => entry.marker);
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
    ...given('heldBy', holderOf(markers, now)?.worker),
    updatedAt: pull.updatedAt,
  };
}

export function stageRank(row: PullRow): number {
  const rank = STAGE_RANK.indexOf(row.stage);
  return rank < 0 ? STAGE_RANK.length : rank;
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

export const stageRows: (pulls: readonly PullRow[]) => readonly StageRow[] = notImplemented;

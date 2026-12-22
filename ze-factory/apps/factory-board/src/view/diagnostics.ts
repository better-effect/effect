import { findingGroups } from '../model/groups.ts';
import type {
  FactoryBoardState,
  Finding,
  FindingGroup,
  FindingLevel,
  StageRow,
} from '../model/types.ts';
import { escapeHTML, link, table } from './html.ts';
import { sinceSpan } from './runners.ts';

const STAGE_HEADERS = Object.freeze(['stage', 'open', 'held', 'failed check', 'oldest update']);
const FINDING_HEADERS = Object.freeze(['finding', 'evidence']);
export const PULLS_PENDING = 'The PRs are not read yet, so the findings of the PRs are not shown.';

export function levelBadge(level: FindingLevel): string {
  return `<span class="level level-${level.toLowerCase()}">${level}</span>`;
}

export function pullsPending(state: Pick<FactoryBoardState, 'head'>): string {
  return state.head.openPulls === undefined ? `<p class="meta">${PULLS_PENDING}</p>` : '';
}

function evidenceID(group: FindingGroup, index: number): string {
  return `finding-${group.rule}-${String(index + 1)}`;
}

function evidenceLink(group: FindingGroup, finding: Finding, index: number): string {
  return link(finding.url, 'evidence', evidenceID(group, index));
}

function headHTML(group: FindingGroup, tail: string): string {
  const rule = `<span class="meta">${group.rule}</span>`;
  return `<p>${levelBadge(group.level)} ${rule} ${escapeHTML(group.text)}${tail}</p><p class="meta">${escapeHTML(group.todo)}</p>`;
}

function groupHTML(group: FindingGroup): string {
  const [only] = group.findings;
  if (group.findings.length === 1 && only !== undefined) {
    return `<div class="finding">${headHTML(group, ` · ${evidenceLink(group, only, 0)}`)}</div>`;
  }
  const rows = group.findings.map((finding, index) => [
    escapeHTML(finding.text),
    evidenceLink(group, finding, index),
  ]);
  return `<div class="finding">${headHTML(group, '')}${table(FINDING_HEADERS, rows)}</div>`;
}

function stageCells(row: StageRow, now: number): readonly string[] {
  return [
    escapeHTML(row.stage),
    String(row.open),
    String(row.held),
    String(row.failing),
    row.oldest === undefined ? '-' : sinceSpan(row.oldest, now),
  ];
}

export function renderDiagnostics(state: FactoryBoardState, now: number): string {
  const { findings, stages } = state;
  const groups = findingGroups(findings, now);
  const list = findings.length === 0 ? '<p>no finding</p>' : groups.map(groupHTML).join('');
  const rows = stages.map((row) => stageCells(row, now));
  const stageTable =
    state.head.openPulls === undefined ? '<p>unknown</p>' : table(STAGE_HEADERS, rows);
  return `<h2>FINDINGS (${String(findings.length)})</h2>${pullsPending(state)}${list}<h2>STAGES</h2>${stageTable}`;
}

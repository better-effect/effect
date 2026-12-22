import { ruleTodo } from '../model/findings.ts';
import type { Finding, FindingLevel, StageRow } from '../model/types.ts';
import { escapeHTML, link, table } from './html.ts';
import { sinceSpan } from './runners.ts';

const STAGE_HEADERS = Object.freeze(['stage', 'open', 'held', 'failed check', 'oldest update']);

export function levelBadge(level: FindingLevel): string {
  return `<span class="level level-${level.toLowerCase()}">${level}</span>`;
}

function findingHTML(finding: Finding): string {
  const head = `${levelBadge(finding.level)} <span class="meta">${finding.rule}</span> ${escapeHTML(finding.text)} · ${link(finding.url, 'evidence')}`;
  return `<div class="finding"><p>${head}</p><p class="meta">${escapeHTML(ruleTodo(finding.rule))}</p></div>`;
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

export function renderDiagnostics(
  findings: readonly Finding[],
  stages: readonly StageRow[],
  now: number,
): string {
  const list = findings.length === 0 ? '<p>no finding</p>' : findings.map(findingHTML).join('');
  const rows = stages.map((row) => stageCells(row, now));
  return `<h2>FINDINGS (${String(findings.length)})</h2>${list}<h2>STAGES</h2>${table(STAGE_HEADERS, rows)}`;
}

import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { findingGroups } from '../model/groups.ts';
import type {
  FactoryBoardState,
  Finding,
  FindingGroup,
  FindingLevel,
  StageRow,
} from '../model/types.ts';
import { link, table } from './ui.tsx';
import { sinceSpan } from './runners.tsx';

const STAGE_HEADERS = Object.freeze(['stage', 'open', 'held', 'failed check', 'oldest update']);
const FINDING_HEADERS = Object.freeze(['finding', 'evidence']);
export const PULLS_PENDING = 'The PRs are not read yet, so the findings of the PRs are not shown.';

export function levelBadge(level: FindingLevel): ReactNode {
  return <span className={`level level-${level.toLowerCase()}`}>{level}</span>;
}

export function pullsPending(state: Pick<FactoryBoardState, 'head'>): ReactNode {
  return state.head.openPulls === undefined ? <p className="meta">{PULLS_PENDING}</p> : '';
}

function evidenceID(group: FindingGroup, index: number): string {
  return `finding-${group.rule}-${String(index + 1)}`;
}

function evidenceLink(group: FindingGroup, finding: Finding, index: number): ReactNode {
  return link(finding.url, 'evidence', evidenceID(group, index));
}

function headView(group: FindingGroup, tail: ReactNode): ReactNode {
  const rule = <span className="meta">{group.rule}</span>;
  return (
    <>
      <p>
        {levelBadge(group.level)} {rule} {group.text}
        {tail}
      </p>
      <p className="meta">{group.todo}</p>
    </>
  );
}

function groupView(group: FindingGroup): ReactNode {
  const [only] = group.findings;
  if (group.findings.length === 1 && only !== undefined) {
    return <div className="finding">{headView(group, <> · {evidenceLink(group, only, 0)}</>)}</div>;
  }
  const rows = group.findings.map((finding, index) => [
    finding.text,
    evidenceLink(group, finding, index),
  ]);
  return (
    <div className="finding">
      {headView(group, '')}
      {table(FINDING_HEADERS, rows)}
    </div>
  );
}

function stageCells(row: StageRow, now: number): readonly ReactNode[] {
  return [
    row.stage,
    String(row.open),
    String(row.held),
    String(row.failing),
    row.oldest === undefined ? '-' : sinceSpan(row.oldest, now),
  ];
}

export function renderDiagnostics(state: FactoryBoardState, now: number): ReactNode {
  const { findings, stages } = state;
  const groups = findingGroups(findings, now);
  const findingsList = findings.length === 0 ? <p>no finding</p> : list(groups.map(groupView));
  const rows = stages.map((row) => stageCells(row, now));
  const stageTable =
    state.head.openPulls === undefined ? <p>unknown</p> : table(STAGE_HEADERS, rows);
  return (
    <>
      <h2>FINDINGS ({String(findings.length)})</h2>
      {pullsPending(state)}
      {findingsList}
      <h2>STAGES</h2>
      {stageTable}
    </>
  );
}

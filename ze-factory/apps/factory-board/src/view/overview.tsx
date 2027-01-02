import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { FINDINGS_SHOWN } from '../config.ts';
import { totalOf } from '../model/order.ts';
import { digits, hhmm } from '../model/texts.ts';
import { findingGroups } from '../model/groups.ts';
import type { FactoryBoardState, FindingGroup, RunnerCard, StageRow } from '../model/types.ts';
import { levelBadge, pullsPending } from './diagnostics.tsx';
import { uniqueKey } from './ui.tsx';
import { cardKey, statusBadge } from './runners.tsx';
import { searchWith } from './sort.tsx';
import { OUTCOME_ORDER } from './tables.tsx';

function labelled(label: string, content: ReactNode): ReactNode {
  return (
    <p className="line">
      <span className="label">{label}</span> {content}
    </p>
  );
}

function groupLine(group: FindingGroup): ReactNode {
  const text = (
    <a id={`group-${group.rule}`} href="#/diagnostics">
      {group.text}
    </a>
  );
  return (
    <p className="finding">
      {levelBadge(group.level)} {text}
    </p>
  );
}

function attention(state: FactoryBoardState, now: number): ReactNode {
  const { findings } = state;
  const head = (
    <h2>
      DIAGNOSTIC FINDINGS ({String(findings.length)}){' '}
      <a id="all-findings" href="#/diagnostics">
        all findings →
      </a>
    </h2>
  );
  const shown = findingGroups(findings, now).slice(0, FINDINGS_SHOWN);
  const lines = shown.length === 0 ? <p>nothing needs attention</p> : list(shown.map(groupLine));
  return (
    <>
      {head}
      {pullsPending(state)}
      {lines}
    </>
  );
}

function slotCount(card: RunnerCard, status: string): number {
  return card.rows.filter((row) => row.status === status).length;
}

function runnerLine(card: RunnerCard): ReactNode {
  const key = cardKey(card);
  const machine = card.machine === undefined ? 'machine unknown' : card.machine;
  const name = (
    <a id={`runner-${key}`} href={`#/runners/${key}`}>
      {card.login} / {machine}
    </a>
  );
  const stop = card.stop === undefined ? '' : ` ${hhmm(card.stop.at)} ${card.stop.reason}`;
  const slots = `slots ${String(slotCount(card, 'WORKS'))} work · ${String(slotCount(card, 'IDLE'))} idle · ${String(slotCount(card, 'EXPIRED'))} expired`;
  return (
    <p className="runner">
      {name} {statusBadge(card.status)}
      {stop} · {slots}
    </p>
  );
}

function runners(cards: readonly RunnerCard[]): ReactNode {
  const head = (
    <h2>
      RUNNERS{' '}
      <a id="all-runners" href="#/runners">
        details →
      </a>
    </h2>
  );
  return (
    <>
      {head}
      {list(cards.map(runnerLine))}
    </>
  );
}

function stageLink(row: StageRow, search: string): ReactNode {
  const href = `${searchWith(search, 'stage', row.stage)}#/prs`;
  return (
    <a id={`stage-${uniqueKey(row.stage)}`} href={href}>
      {row.stage} {String(row.open)}
    </a>
  );
}

function openPulls(state: FactoryBoardState, search: string): ReactNode {
  const { stages } = state;
  if (state.head.openPulls === undefined) return labelled('OPEN PRS', 'unknown');
  const total = totalOf(stages.map((row) => row.open));
  const links = stages.filter((row) => row.open > 0).map((row) => stageLink(row, search));
  return labelled(
    'OPEN PRS',
    links.length === 0 ? (
      String(total)
    ) : (
      <>
        {String(total)}: {list(links, ' · ')}
      </>
    ),
  );
}

function day(state: FactoryBoardState): ReactNode {
  const { rows } = state.totals;
  const outcomes = OUTCOME_ORDER.map(
    (name) => [name, totalOf(rows.map((row) => row.outcomes[name]))] as const,
  )
    .filter(([, count]) => count > 0)
    .map(([name, count]) => `${String(count)} ${name}`);
  const parts = [
    `${String(totalOf(rows.map((row) => row.runs)))} traces`,
    ...outcomes,
    `${digits(totalOf(rows.map((row) => row.tokens)))} tokens`,
    `$${totalOf(rows.map((row) => row.cost)).toFixed(2)}`,
    `${String(totalOf(rows.map((row) => row.unknown)))} unknown`,
  ];
  return labelled('24 HOURS', parts.join(' · '));
}

export function renderOverview(state: FactoryBoardState, now: number, search: string): ReactNode {
  const jobs = state.jobs.map((job) => `${job.job} ${job.holder ?? 'nobody'}`);
  return list([
    attention(state, now),
    runners(state.runners),
    labelled('JOBS', jobs.join(' · ')),
    openPulls(state, search),
    day(state),
  ]);
}

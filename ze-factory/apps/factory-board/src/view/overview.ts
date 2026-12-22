import { FINDINGS_SHOWN } from '../config.ts';
import { totalOf } from '../model/order.ts';
import { digits, hhmm } from '../model/texts.ts';
import { findingGroups } from '../model/groups.ts';
import type { FactoryBoardState, FindingGroup, RunnerCard, StageRow } from '../model/types.ts';
import { levelBadge, pullsPending } from './diagnostics.ts';
import { escapeHTML, uniqueKey } from './html.ts';
import { cardKey, statusBadge } from './runners.ts';
import { searchWith } from './sort.ts';
import { OUTCOME_ORDER } from './tables.ts';

function labelled(label: string, content: string): string {
  return `<p class="line"><span class="label">${label}</span> ${content}</p>`;
}

function groupLine(group: FindingGroup): string {
  const text = `<a id="group-${group.rule}" href="#/diagnostics">${escapeHTML(group.text)}</a>`;
  return `<p class="finding">${levelBadge(group.level)} ${text}</p>`;
}

function attention(state: FactoryBoardState, now: number): string {
  const { findings } = state;
  const head = `<h2>NEEDS ATTENTION (${String(findings.length)}) <a id="all-findings" href="#/diagnostics">all findings →</a></h2>`;
  const shown = findingGroups(findings, now).slice(0, FINDINGS_SHOWN);
  const lines =
    shown.length === 0 ? '<p>nothing needs attention</p>' : shown.map(groupLine).join('');
  return head + pullsPending(state) + lines;
}

function slotCount(card: RunnerCard, status: string): number {
  return card.rows.filter((row) => row.status === status).length;
}

function runnerLine(card: RunnerCard): string {
  const key = cardKey(card);
  const machine = card.machine === undefined ? 'machine unknown' : escapeHTML(card.machine);
  const name = `<a id="runner-${key}" href="#/runners/${key}">${escapeHTML(card.login)} / ${machine}</a>`;
  const stop =
    card.stop === undefined ? '' : ` ${hhmm(card.stop.at)} ${escapeHTML(card.stop.reason)}`;
  const slots = `slots ${String(slotCount(card, 'WORKS'))} work · ${String(slotCount(card, 'IDLE'))} idle · ${String(slotCount(card, 'EXPIRED'))} expired`;
  return `<p class="runner">${name} ${statusBadge(card.status)}${stop} · ${slots}</p>`;
}

function runners(cards: readonly RunnerCard[]): string {
  const head = '<h2>RUNNERS <a id="all-runners" href="#/runners">details →</a></h2>';
  return head + cards.map(runnerLine).join('');
}

function stageLink(row: StageRow, search: string): string {
  const href = escapeHTML(`${searchWith(search, 'stage', row.stage)}#/prs`);
  return `<a id="stage-${uniqueKey(row.stage)}" href="${href}">${escapeHTML(row.stage)} ${String(row.open)}</a>`;
}

function openPulls(state: FactoryBoardState, search: string): string {
  const { stages } = state;
  if (state.head.openPulls === undefined) return labelled('OPEN PRS', 'unknown');
  const total = totalOf(stages.map((row) => row.open));
  const links = stages.filter((row) => row.open > 0).map((row) => stageLink(row, search));
  return labelled(
    'OPEN PRS',
    links.length === 0 ? String(total) : `${String(total)}: ${links.join(' · ')}`,
  );
}

function day(state: FactoryBoardState): string {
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

export function renderOverview(state: FactoryBoardState, now: number, search: string): string {
  const jobs = state.jobs.map(
    (job) => `${escapeHTML(job.job)} ${escapeHTML(job.holder ?? 'nobody')}`,
  );
  return [
    attention(state, now),
    runners(state.runners),
    labelled('JOBS', jobs.join(' · ')),
    openPulls(state, search),
    day(state),
  ].join('');
}

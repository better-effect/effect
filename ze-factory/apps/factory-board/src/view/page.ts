import { BOARD_CONFIG } from '../config.ts';
import type { BoardHead, FactoryBoardState } from '../model/types.ts';
import { boardStatus } from '../reader/policy.ts';
import type { ReadFailure, ReadStatus } from '../reader/types.ts';
import { anchor, ageText, countdownText, digits, escapeHTML, hhmm } from './html.ts';
import { pullsPending, renderDiagnostics } from './diagnostics.ts';
import { renderOverview } from './overview.ts';
import type { BoardView, Route, TabName } from './route.ts';
import { renderRunners, statusBadge } from './runners.ts';
import { renderRuns } from './runs.ts';
import { renderEvents, renderJobs, renderPulls, renderTotals } from './tables.ts';

const POLICY =
  "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src data:; form-action 'none'; base-uri 'none'";

function causeText(failure: ReadFailure): string {
  switch (failure.kind) {
    case 'token':
      return '401 the token of gh is refused';
    case 'limit':
      return `${String(failure.status)} limit${failure.resetAt === undefined ? '' : `, reset at ${hhmm(failure.resetAt)}`}`;
    case 'network':
      return `network: ${failure.message}`;
    case 'http':
      return `http ${String(failure.status)}`;
    case 'answer':
      return `answer: ${failure.message}`;
    default:
      return failure satisfies never;
  }
}

function readLine(status: ReadStatus, now: number): string {
  const { lastOkAt, nextAt, limit } = status;
  const parts = [
    lastOkAt === undefined
      ? 'no read yet'
      : `read <span data-since="${String(lastOkAt)}">${ageText(lastOkAt, now)}</span> ago`,
  ];
  if (nextAt !== undefined) {
    const left = countdownText(Math.max(nextAt, now), now);
    parts.push(`next in <span data-next="${String(nextAt)}">${left}</span>`);
  }
  if (limit !== undefined) {
    parts.push(`limit ${digits(limit.remaining)} / ${digits(limit.limit)}`);
  }
  parts.push(statusBadge(boardStatus(status, now)));
  return parts.join(' · ');
}

function skippedLink(head: BoardHead): string {
  if (head.skipped === 0) return '';
  const noun = head.skipped === 1 ? 'comment' : 'comments';
  return ` · ${anchor(head.firstSkippedURL ?? '', `${String(head.skipped)} ${noun} not read`)}`;
}

function countLine(head: BoardHead): string {
  const questions = head.questionsWaiting === undefined ? 'unknown' : String(head.questionsWaiting);
  const pulls = head.openPulls === undefined ? 'unknown' : String(head.openPulls);
  return `runners ${String(head.runnersLive)} live · slots ${String(head.slotsWork)} work, ${String(head.slotsIdle)} idle, ${String(head.slotsExpired)} expired · open PRs ${pulls} · questions waiting ${questions}${skippedLink(head)}`;
}

function option(login: string, text: string): string {
  return `<option value="${escapeHTML(login)}">${escapeHTML(text)}</option>`;
}

export function renderOptions(logins: readonly string[]): string {
  return [option('', 'all'), ...logins.map((login) => option(login, login))].join('');
}

function headHTML(state: FactoryBoardState, status: ReadStatus, now: number): string {
  const cause =
    status.failure === undefined
      ? ''
      : `<p class="cause">${escapeHTML(causeText(status.failure))}</p>`;
  return `<div class="head"><p>${readLine(status, now)}</p>${cause}<p>${countLine(state.head)}</p></div>`;
}

export function renderShell(): string {
  const lists = `<span id="pr-lists"><label>PR stage <select id="stage"></select></label> <label>PR author <select id="author"></select></label></span>`;
  const controls = `<p><label>contributor <select id="contributor"></select></label> ${lists} <span class="meta">times are UTC</span></p>`;
  return `<header><h1>ze-factory · ${escapeHTML(BOARD_CONFIG.repo)}</h1><nav id="tabs"></nav>${controls}</header><div id="data"></div>`;
}

interface TabSpec {
  readonly tab: TabName;
  readonly href: string;
  readonly label: string;
}

const TABS: readonly TabSpec[] = Object.freeze([
  Object.freeze({ tab: 'overview', href: '#/', label: 'Overview' }),
  Object.freeze({ tab: 'runners', href: '#/runners', label: 'Runners' }),
  Object.freeze({ tab: 'prs', href: '#/prs', label: 'PRs' }),
  Object.freeze({ tab: 'runs', href: '#/runs', label: 'Runs' }),
  Object.freeze({ tab: 'events', href: '#/events', label: 'Events' }),
  Object.freeze({ tab: 'diagnostics', href: '#/diagnostics', label: 'Diagnostics' }),
] as const);

const COUNTS: Readonly<Partial<Record<TabName, (state: FactoryBoardState) => number | undefined>>> =
  Object.freeze({
    prs: (state) => (state.head.openPulls === undefined ? undefined : state.pulls.length),
    runs: (state) => state.runs.length,
    diagnostics: (state) => state.findings.length,
  });

function countOf(state: FactoryBoardState, tab: TabName): string {
  const count = COUNTS[tab];
  const value = count?.(state);
  return value === undefined ? '' : ` ${String(value)}`;
}

function tabLink(state: FactoryBoardState, route: Route, spec: TabSpec): string {
  const high =
    spec.tab === 'diagnostics' && state.findings.some((finding) => finding.level === 'HIGH')
      ? ' class="level-high"'
      : '';
  const current = spec.tab === route.tab ? ' aria-current="page"' : '';
  return `<a id="tab-${spec.tab}"${high} href="${spec.href}"${current}>${spec.label}${countOf(state, spec.tab)}</a>`;
}

export function renderTabs(state: FactoryBoardState, route: Route): string {
  return TABS.map((spec) => tabLink(state, route, spec)).join('');
}

type TabRenderer = (state: FactoryBoardState, now: number, view: BoardView) => string;

const RENDERERS: Readonly<Record<TabName, TabRenderer>> = Object.freeze({
  overview: (state, now, view) => renderOverview(state, now, view.search),
  runners: (state, now) => renderRunners(state.runners, now) + renderJobs(state.jobs, now),
  prs: (state, now, view) =>
    state.head.openPulls === undefined
      ? `<h2>OPEN PRS (unknown)</h2>${pullsPending(state)}`
      : renderPulls(state.pulls, now, view.pulls),
  runs: (state, now, view) => renderTotals(state.totals) + renderRuns(state.runs, now, view.runs),
  events: (state) => renderEvents(state.events),
  diagnostics: (state, now) => renderDiagnostics(state, now),
});

export function renderBoard(
  state: FactoryBoardState,
  status: ReadStatus,
  now: number,
  view: BoardView,
): string {
  return headHTML(state, status, now) + RENDERERS[view.route.tab](state, now, view);
}

export function renderFailure(message: string): string {
  return `<p class="cause">The board could not start: ${escapeHTML(message)}</p>`;
}

export function pageHTML(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ze-factory board</title><link rel="icon" href="data:,"><link rel="stylesheet" href="board.css"></head><body><main id="board"></main><script type="module" src="board.js"></script></body></html>`;
}

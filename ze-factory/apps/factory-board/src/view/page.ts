import { BOARD_CONFIG } from '../config.ts';
import type { BoardHead, FactoryBoardState } from '../model/types.ts';
import { boardStatus } from '../reader/policy.ts';
import type { ReadFailure, ReadStatus } from '../reader/types.ts';
import { anchor, ageText, countdownText, digits, escapeHTML, hhmm } from './html.ts';
import { renderRunners, statusBadge } from './runners.ts';
import { renderEvents, renderJobs, renderPulls, renderTotals } from './tables.ts';

const POLICY =
  "default-src 'self'; connect-src https://api.github.com; script-src 'self'; style-src 'self'; form-action 'none'; base-uri 'none'";

function causeText(failure: ReadFailure): string {
  switch (failure.kind) {
    case 'token':
      return '401 bad token';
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
  return `runners ${String(head.runnersLive)} live · slots ${String(head.slotsWork)} work, ${String(head.slotsIdle)} idle, ${String(head.slotsExpired)} expired · open PRs ${String(head.openPulls)} · questions waiting ${questions}${skippedLink(head)}`;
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
  const title = `<h1>ze-factory · ${escapeHTML(BOARD_CONFIG.repo)}</h1>`;
  const controls = `<p><label>contributor <select id="contributor"></select></label> <button id="forget-token" type="button">forget token</button> <span class="meta">times are UTC</span></p>`;
  return `<header>${title}${controls}</header><div id="data"></div>`;
}

export function renderBoard(state: FactoryBoardState, status: ReadStatus, now: number): string {
  return [
    headHTML(state, status, now),
    renderRunners(state.runners, now),
    renderJobs(state.jobs, now),
    renderPulls(state.pulls, now),
    renderTotals(state.totals),
    renderEvents(state.events),
  ].join('');
}

export function renderFailure(message: string): string {
  return `<p class="cause">The board could not start: ${escapeHTML(message)}</p>`;
}

export function renderTokenForm(problem?: string): string {
  const cause = problem === undefined ? '' : `<p class="cause">${escapeHTML(problem)}</p>`;
  return `<form id="token-form" method="post"><h1>ze-factory · ${escapeHTML(BOARD_CONFIG.repo)}</h1>${cause}<p>The board reads GitHub with your token. Make a fine-grained token with the access Public repositories (read-only). The token stays in this browser and goes only to api.github.com.</p><input type="password" name="token" autocomplete="off" required> <button type="submit">save token</button></form>`;
}

export function pageHTML(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ze-factory board</title><link rel="stylesheet" href="board.css"></head><body><main id="board"></main><script type="module" src="board.js"></script></body></html>`;
}

import { notImplemented } from '@better-effect/kernel';
import { BOARD_CONFIG } from '../config.ts';
import type { FactoryBoardState } from '../model/types.ts';
import type { ReadStatus } from '../reader/types.ts';
import { escapeHTML } from './html.ts';
import type { PullView } from './pull-view.ts';

const POLICY =
  "default-src 'self'; connect-src https://api.github.com; script-src 'self'; style-src 'self'; form-action 'none'; base-uri 'none'";

function option(login: string, text: string): string {
  return `<option value="${escapeHTML(login)}">${escapeHTML(text)}</option>`;
}

export function renderOptions(logins: readonly string[]): string {
  return [option('', 'all'), ...logins.map((login) => option(login, login))].join('');
}

export function renderShell(): string {
  const controls = `<p><label>contributor <select id="contributor"></select></label> <button id="forget-token" type="button">forget token</button> <span class="meta">times are UTC</span></p>`;
  return `<header><h1>ze-factory · ${escapeHTML(BOARD_CONFIG.repo)}</h1>${controls}</header><div id="data"></div>`;
}

export const renderBoard: (
  state: FactoryBoardState,
  status: ReadStatus,
  now: number,
  view: PullView,
) => string = notImplemented;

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

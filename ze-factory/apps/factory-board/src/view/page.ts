import { notImplemented } from '@better-effect/kernel';
import { BOARD_CONFIG } from '../config.ts';
import type { FactoryBoardState } from '../model/types.ts';
import type { ReadStatus } from '../reader/types.ts';
import { escapeHTML } from './html.ts';
import type { BoardView, Route } from './route.ts';

const POLICY =
  "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src data:; form-action 'none'; base-uri 'none'";

function option(login: string, text: string): string {
  return `<option value="${escapeHTML(login)}">${escapeHTML(text)}</option>`;
}

export function renderOptions(logins: readonly string[]): string {
  return [option('', 'all'), ...logins.map((login) => option(login, login))].join('');
}

export function renderShell(): string {
  const controls = `<p><label>contributor <select id="contributor"></select></label> <label>PR stage <select id="stage"></select></label> <label>PR author <select id="author"></select></label> <span class="meta">times are UTC</span></p>`;
  return `<header><h1>ze-factory · ${escapeHTML(BOARD_CONFIG.repo)}</h1>${controls}</header><div id="data"></div>`;
}

export const renderTabs: (state: FactoryBoardState, route: Route) => string = notImplemented;

export const renderBoard: (
  state: FactoryBoardState,
  status: ReadStatus,
  now: number,
  view: BoardView,
) => string = notImplemented;

export function renderFailure(message: string): string {
  return `<p class="cause">The board could not start: ${escapeHTML(message)}</p>`;
}

export function pageHTML(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ze-factory board</title><link rel="icon" href="data:,"><link rel="stylesheet" href="board.css"></head><body><main id="board"></main><script type="module" src="board.js"></script></body></html>`;
}

export interface BoardConfig {
  readonly repo: string;
  readonly sweepLog: number;
  readonly apiRoot: string;
  readonly sweepLogLabel: string;
  readonly waitLabel: string;
}

export const BOARD_CONFIG: BoardConfig = Object.freeze({
  repo: 'better-effect/effect',
  sweepLog: 3050,
  apiRoot: 'https://api.github.com',
  sweepLogLabel: 'kind:sweep-log',
  waitLabel: 'wait:owner',
});

export const POLL_MS = 30_000;
export const FULL_READ_MS = 600_000;
export const STALE_MS = 90_000;
export const BEAT_FRESH_MS = 600_000;
export const DAY_MS = 86_400_000;
export const PAGE_SIZE = 100;
export const MAX_PAGES = 50;
export const EVENT_LIMIT = 50;
export const HEAD_LENGTH = 7;
export const TOKEN_KEY = 'factory-board-token';

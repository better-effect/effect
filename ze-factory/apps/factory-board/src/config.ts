import { DAY_MS } from '@better-effect/zf-model';
export { DAY_MS };

export interface FindingLimits {
  readonly expiredMs: number;
  readonly failures: number;
  readonly longRunMs: number;
  readonly waitMs: number;
  readonly offPath: number;
}

export interface BoardConfig {
  readonly repo: string;
  readonly actsFor: Readonly<Record<string, string>>;
  readonly reportJob: string;
  readonly sweepLog: number;
  readonly apiRoot: string;
  readonly sweepLogLabel: string;
  readonly waitLabel: string;
  readonly storeWindowMs: number;
  readonly limits: FindingLimits;
}

export const BOARD_CONFIG: BoardConfig = Object.freeze({
  repo: 'better-effect/effect',
  actsFor: Object.freeze({ 'ze-factory[bot]': 'valorkin' }),
  reportJob: 'questions',
  sweepLog: 3050,
  apiRoot: 'https://api.github.com',
  sweepLogLabel: 'kind:sweep-log',
  waitLabel: 'wait:owner',
  storeWindowMs: DAY_MS,
  limits: Object.freeze({
    expiredMs: 300_000,
    failures: 2,
    longRunMs: 7_200_000,
    waitMs: 28_800_000,
    offPath: 3,
  }),
});

export const FINDINGS_SHOWN = 5;

export const POLL_MS = 30_000;
export const FULL_READ_MS = 600_000;
export const STALE_MS = 90_000;
export const GRAPH_FRESH_MS = 120_000;
export const SNAPSHOT_KEEP_MS = 120_000;
export const SNAPSHOT_FAILED_MS = 15_000;
export const LOW_BUDGET_RATIO = 0.2;
export const LOW_BUDGET_MS = 300_000;
export const BEAT_FRESH_MS = 600_000;
export const PAGE_SIZE = 100;
export const MAX_PAGES = 50;
export const EVENT_LIMIT = 50;
export const HEAD_LENGTH = 7;
export const API_PREFIX = '/api';
export const PROXY_BODY_MAX = 65_536;
export const UPSTREAM_TIMEOUT_MS = 20_000;
export const UNREACHABLE_HEADER = 'x-factory-board';
export const UNREACHABLE_VALUE = 'unreachable';

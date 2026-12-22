import { parseFlags, textFlag } from '@better-effect/tools-otel-report';
import type { FlagKinds } from '@better-effect/tools-otel-report';
import { DEFAULT_REPOSITORY } from '@better-effect/tools-pick';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'worker-report:';
export const DEFAULT_WINDOW = 120;
export const DEFAULT_COST_WINDOW = 1440;
export const MILLIS_IN_MINUTE = 60_000;
export const T3_DATA_VARIABLE = 'T3_STATE_FILE';
export const USAGE =
  'usage: worker-report [--self [--tracked-only] [--main-clone <path>]] [--window <minutes>] [--slot <id>] [--issue <n>] [--runs <file>] [--dir <folder>] [--repo <owner/name>] [--no-tracker] [--all] [--json] [--cost] [--prices <file>]';

export interface Options {
  readonly self: boolean;
  readonly trackedOnly: boolean;
  readonly mainClone: string | undefined;
  readonly window: number;
  readonly slot: string | undefined;
  readonly issue: number | undefined;
  readonly runs: string | undefined;
  readonly directory: string | undefined;
  readonly repository: string;
  readonly tracker: boolean;
  readonly all: boolean;
  readonly json: boolean;
  readonly cost: boolean;
  readonly prices: string | undefined;
}

const FLAGS: FlagKinds = Object.freeze({
  self: 'boolean',
  'tracked-only': 'boolean',
  'main-clone': 'string',
  window: 'string',
  slot: 'string',
  issue: 'string',
  runs: 'string',
  dir: 'string',
  repo: 'string',
  'no-tracker': 'boolean',
  all: 'boolean',
  json: 'boolean',
  cost: 'boolean',
  prices: 'string',
});

export function parseOptions(args: readonly string[]): Options | undefined {
  const values = parseFlags(args, FLAGS);
  if (values === undefined) return undefined;
  const cost = values['cost'] === true;
  const window = Number(
    textFlag(values, 'window') ?? (cost ? DEFAULT_COST_WINDOW : DEFAULT_WINDOW),
  );
  const issueText = textFlag(values, 'issue');
  const issue = issueText === undefined ? undefined : Number(issueText);
  if (!Number.isFinite(window) || window <= 0) return undefined;
  if (issue !== undefined && !Number.isInteger(issue)) return undefined;
  return {
    self: values['self'] === true,
    trackedOnly: values['tracked-only'] === true,
    mainClone: textFlag(values, 'main-clone'),
    window: window * MILLIS_IN_MINUTE,
    slot: textFlag(values, 'slot'),
    issue,
    runs: textFlag(values, 'runs'),
    directory: textFlag(values, 'dir'),
    repository: textFlag(values, 'repo') ?? DEFAULT_REPOSITORY,
    tracker: values['no-tracker'] !== true,
    all: values['all'] === true,
    json: values['json'] === true,
    cost,
    prices: textFlag(values, 'prices'),
  };
}

import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { isCategoryStage } from './categories.ts';
import { choose, DEFAULT_LIMIT, vendorOf, WORK_STATES } from './model.ts';
import type { Board, Details, Pick, Worker } from './model.ts';
import { DEFAULT_REPOSITORY, loadBoard, trackerDetails } from './tracker.ts';
import type { SyncResult } from '@better-effect/kernel';
import type { PickError } from './airlocks/gh.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'pick:';
export const USAGE =
  'usage: pick --worker <agent id> --model <model id> [--states <state|state:category,…>] [--limit <n>] [--repo <owner/name>]';
export const NOTHING = 'pick: no item is free for you now. End the run.';
export const TITLE_LENGTH = 70;

export interface Options {
  readonly worker: Worker;
  readonly limit: number;
  readonly repository: string;
}

export interface Sources {
  readonly board: (repository: string) => SyncResult<Board, PickError>;
  readonly details: (repository: string) => Details;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export const TRACKER: Sources = Object.freeze({
  board: (repository: string) => loadBoard(repository, Date.now()),
  details: trackerDetails,
});

function pairs(args: readonly string[]): ReadonlyMap<string, string> | undefined {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    const value = args[index + 1];
    if (name?.startsWith('--') !== true || value === undefined) return undefined;
    values.set(name.slice(2), value);
  }
  return values;
}

function validStates(states: readonly string[]): boolean {
  return states.every(
    (state) => WORK_STATES.includes(state) || state === 'decide' || isCategoryStage(state),
  );
}

function limitOf(values: ReadonlyMap<string, string>): number | undefined {
  const limit = Number(values.get('limit') ?? DEFAULT_LIMIT);
  return Number.isSafeInteger(limit) && limit >= 1 ? limit : undefined;
}

function statesOf(values: ReadonlyMap<string, string>): readonly string[] | undefined {
  const states = values.get('states')?.split(',') ?? WORK_STATES;
  return validStates(states) ? states : undefined;
}

export function parseOptions(args: readonly string[]): Options | undefined {
  const values = pairs(args) ?? new Map<string, string>();
  const id = values.get('worker');
  const model = values.get('model');
  const states = statesOf(values);
  const limit = limitOf(values);
  if (id === undefined || model === undefined || states === undefined || limit === undefined) {
    return undefined;
  }
  return {
    worker: { id, model, vendor: vendorOf(model), states },
    limit,
    repository: values.get('repo') ?? DEFAULT_REPOSITORY,
  };
}

export function lineOf(pick: Pick): string {
  const pull = pick.pull === undefined ? 'no-pr' : `pr=#${String(pick.pull)}`;
  const hint = pick.hint === '' ? '' : ` (${pick.hint})`;
  return `#${String(pick.number)} ${pick.state} ${pick.priority} ${pull} ${pick.title.slice(0, TITLE_LENGTH)}${hint}`;
}

export function run(args: readonly string[], sources: Sources = TRACKER): Outcome {
  const options = parseOptions(args);
  if (options === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
  const board = sources.board(options.repository);
  if (board.kind !== 'ok') {
    return { code: EXIT_FAILURE, lines: [`${LINE_PREFIX} ${errorMessage(causeOf(board))}`] };
  }
  const picks = choose(
    board.value,
    options.worker,
    sources.details(options.repository),
    options.limit,
  );
  return { code: EXIT_PASS, lines: picks.length === 0 ? [NOTHING] : picks.map(lineOf) };
}

export function main(args: readonly string[]): number {
  const outcome = run(args);
  const print = outcome.code === EXIT_PASS ? console.log : console.error;
  print(outcome.lines.join('\n'));
  return outcome.code;
}

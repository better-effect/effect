import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GhFailure } from './gh-support.ts';
import { choose } from './choose.ts';
import { DEFAULT_LIMIT, WORK_STATES } from './model.ts';
import { validStage } from './categories.ts';
import { vendorOf } from './vendors.ts';
import type { VendorRule } from './vendors.ts';
import type { Board, Pick, Sources, Worker } from './model.ts';
import { DEFAULT_REPOSITORY, trackerSources } from './tracker.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'pick:';
export const USAGE =
  'usage: pick --worker <agent id> --model <model id> [--states <state|state:category,…>] [--limit <n>] [--repo <owner/name>] [--models <models file>] [--limits <limits file>] [--no-cache]';
export const NOTHING = 'pick: no item is free for you now. End the run.';
export const TITLE_LENGTH = 70;

export interface Options {
  readonly worker: Worker;
  readonly limit: number;
  readonly repository: string;
  readonly fresh?: boolean;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
  readonly notes?: readonly string[];
}

export const NO_CACHE_FLAG = 'no-cache';

type Flags = ReadonlyMap<string, readonly string[]>;

function addFlag(
  flags: Map<string, readonly string[]>,
  name: string,
  words: readonly string[],
): boolean {
  if (name === NO_CACHE_FLAG) {
    if (words.length > 0) return false;
    flags.set(name, words);
    return true;
  }
  if (words.length === 0 || (name !== 'states' && words.length > 1)) return false;
  flags.set(name, words);
  return true;
}

function flagsOf(args: readonly string[]): Flags | undefined {
  const flags = new Map<string, readonly string[]>();
  let name: string | undefined;
  let words: string[] = [];
  for (const word of args) {
    if (word.startsWith('--')) {
      if (name !== undefined && !addFlag(flags, name, words)) return undefined;
      name = word.slice(2);
      words = [];
    } else if (name === undefined) {
      return undefined;
    } else {
      words.push(word);
    }
  }
  if (name !== undefined && !addFlag(flags, name, words)) return undefined;
  return flags;
}

function validStates(states: readonly string[]): boolean {
  return states.every(
    (state) =>
      state === 'decide' || (state.includes(':') ? validStage(state) : WORK_STATES.includes(state)),
  );
}

function limitOf(values: Flags): number | undefined {
  const limit = Number(values.get('limit')?.[0] ?? DEFAULT_LIMIT);
  return Number.isSafeInteger(limit) && limit >= 1 ? limit : undefined;
}

function statesOf(values: Flags): readonly string[] | undefined {
  const states = values.get('states')?.flatMap((word) => word.split(',')) ?? WORK_STATES;
  return validStates(states) ? states : undefined;
}

function optionsOf(
  values: Flags,
  rules: readonly VendorRule[],
  reviewers: readonly string[],
): Options | undefined {
  const id = values.get('worker')?.[0];
  const model = values.get('model')?.[0];
  const states = statesOf(values);
  const limit = limitOf(values);
  if (id === undefined || model === undefined || states === undefined || limit === undefined) {
    return undefined;
  }
  const vendor = vendorOf(model, rules);
  return {
    worker: {
      id,
      model,
      vendor,
      states,
      vendorRules: rules,
      ...(reviewers.includes(vendor) ? { sameVendorReviewer: true } : {}),
    },
    limit,
    repository: values.get('repo')?.[0] ?? DEFAULT_REPOSITORY,
    fresh: values.has(NO_CACHE_FLAG),
  };
}

export function parseOptions(
  args: readonly string[],
  rules: readonly VendorRule[] = [],
  reviewers: readonly string[] = [],
): Options | undefined {
  const values = flagsOf(args);
  return values === undefined ? undefined : optionsOf(values, rules, reviewers);
}

export function lineOf(item: Pick): string {
  const pull = item.pull === undefined ? 'no-pr' : `pr=#${String(item.pull)}`;
  const hint = item.hint === '' ? '' : ` (${item.hint})`;
  return `#${String(item.number)} ${item.state} ${item.priority} ${pull} ${item.title.slice(0, TITLE_LENGTH)}${hint}`;
}

function readBoard(
  sources: Sources,
  options: Options,
): Op<{ readonly board: Board } | { readonly failure: GhFailure }> {
  return orElse(
    map(sources.board(options.repository, options.fresh === true), (board) => ({ board })),
    (failure) => op('board-unreadable')(async () => Promise.resolve({ failure })),
  );
}

function readOptions(args: readonly string[], sources: Sources): Options | undefined {
  const modelsFile = flagsOf(args)?.get('models')?.[0];
  return parseOptions(
    args,
    sources.vendorRules?.(modelsFile) ?? [],
    sources.sameVendorReviewers?.(modelsFile) ?? [],
  );
}

export function pick(args: readonly string[], sources: Sources = trackerSources()): Op<Outcome> {
  return op('pick')(async (ctx) => {
    const options = readOptions(args, sources);
    if (options === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
    const read = await ctx.use(readBoard(sources, options));
    if ('failure' in read) {
      return {
        code: EXIT_FAILURE,
        lines: [`${LINE_PREFIX} ${read.failure.message}`],
        notes: sources.summary === undefined ? [] : [sources.summary()],
      };
    }
    const picks = await ctx.use(
      choose(
        read.board,
        options.worker,
        sources.details(options.repository, options.fresh === true),
        options.limit,
        undefined,
        undefined,
        sources.heldLimits?.(flagsOf(args)?.get('limits')?.[0]),
      ),
    );
    return {
      code: EXIT_PASS,
      lines: picks.length === 0 ? [NOTHING] : picks.map(lineOf),
      notes: sources.summary === undefined ? [] : [sources.summary()],
    };
  });
}

import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { PlanBaseError } from './repository.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'plan-base-check:';
export const GUIDE = 'ai-sdlc/common-knowledge/planning/plan-sections.md';
export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const SHORT_SHA_LENGTH = 8;
export const USAGE =
  'usage: plan-base-check (--file <path> | --issue <n>) [--repo <owner/name>] [--cwd <dir>]';
export const FIX_LINE =
  'Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha.';
export const NO_BASE_LINE = `${LINE_PREFIX} the plan has no "Base:" line.`;
export const ADD_BASE_FIX =
  'Fix: add a line "Base: <sha>" with the output of: git rev-parse origin/main';
export const UNKNOWN_BASE_FIX =
  'Fix: set "Base:" to a sha on origin/main, for example the output of: git rev-parse origin/main';
const OPTION_NAMES: readonly string[] = Object.freeze(['--file', '--issue', '--repo', '--cwd']);
const ISSUE_NUMBER: Readonly<RegExp> = Object.freeze(/^[1-9]\d*$/);

export type PlanInput =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'issue'; readonly number: number; readonly repository: string };

export interface Options {
  readonly input: PlanInput;
  readonly cwd: string;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export type PlanSource = (options: Options) => Op<string, PlanBaseError>;

export const SOURCE: PlanSource = notImplemented;

function optionsOf(values: ReadonlyMap<string, string>): Options | undefined {
  const file = values.get('--file');
  const issue = values.get('--issue');
  if ((file === undefined) === (issue === undefined)) return undefined;
  const cwd = values.get('--cwd') ?? process.cwd();
  if (file !== undefined) return { input: { kind: 'file', path: file }, cwd };
  if (issue === undefined || !ISSUE_NUMBER.test(issue)) return undefined;
  const repository = values.get('--repo') ?? DEFAULT_REPOSITORY;
  return { input: { kind: 'issue', number: Number(issue), repository }, cwd };
}

export function parseOptions(args: readonly string[]): Options | undefined {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    const value = args[index + 1];
    if (name === undefined || value === undefined || !OPTION_NAMES.includes(name)) return undefined;
    values.set(name, value);
  }
  return optionsOf(values);
}

export const planBaseCheck: (args: readonly string[], source?: PlanSource) => Op<Outcome> =
  notImplemented;

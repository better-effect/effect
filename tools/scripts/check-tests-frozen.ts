import { argv } from 'node:process';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { git, realPath } from './airlocks/git.ts';
import { listDiffEndpoints, outstandingPaths, frozenChanges } from './frozen-diff.ts';
import {
  describeOutcome,
  entryOf,
  historyOf,
  isAncestor,
  isInheritedFromBase,
  knowsCommit,
  ownFrozenChanges,
  refuse,
  sameEntry,
  worktreeEntry,
} from './frozen-history.ts';
import type { GateFailure, History } from './frozen-history.ts';

export const DEFAULT_BASE_REF = 'origin/main';

const USAGE = 'usage: check-tests-frozen <red-sha> [--committed]';
const COMMITTED_FLAG = '--committed';
const SHORT_SHA_LENGTH = 7;
const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const EXIT_ERROR = 2;

interface Parsed {
  readonly sha: string;
  readonly committed: boolean;
}

function parseArgs(args: readonly string[]): Parsed | undefined {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const positional = args.filter((arg) => !arg.startsWith('--'));
  const sha = positional[0];
  if (sha === undefined || flags.some((flag) => flag !== COMMITTED_FLAG)) return undefined;
  return { sha, committed: flags.includes(COMMITTED_FLAG) };
}

async function resolveCommit(cwd: string, sha: string): Promise<Result<string, GateFailure>> {
  const inside = await git(cwd, ['rev-parse', '--is-inside-work-tree']);
  if (inside.kind === 'failure') return refuse('not a git repository');
  if (inside.kind !== 'ok') return inside;
  const commit = await git(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]);
  if (commit.kind === 'failure') return refuse(`unknown commit ${sha}`);
  return commit.kind === 'ok' ? ok(commit.value.trim()) : commit;
}

async function exemption(
  cwd: string,
  red: string,
): Promise<Result<History | undefined, GateFailure>> {
  const known = await knowsCommit(cwd, DEFAULT_BASE_REF);
  if (known.kind !== 'ok') return known;
  if (!known.value) return ok(undefined);
  const ancestor = await isAncestor(cwd, red, DEFAULT_BASE_REF);
  if (ancestor.kind !== 'ok') return ancestor;
  if (ancestor.value) return ok(undefined);
  const history = await historyOf(cwd, red, DEFAULT_BASE_REF);
  return history.kind === 'failure' ? refuse(`cannot compare with ${DEFAULT_BASE_REF}`) : history;
}

async function holdsHeadEntry(cwd: string, file: string): Promise<Result<boolean, GateFailure>> {
  const disk = await worktreeEntry(cwd, file);
  if (disk.kind !== 'ok') return disk;
  const head = await entryOf(cwd, 'HEAD', file);
  return head.kind === 'ok' ? ok(sameEntry(disk.value, head.value)) : head;
}

async function findings(
  cwd: string,
  sha: string,
  committed: boolean,
): Promise<Result<readonly string[], GateFailure>> {
  const history = await exemption(cwd, sha);
  if (history.kind !== 'ok') return history;
  const endpoints = await listDiffEndpoints({ cwd, sha, committed });
  if (endpoints.kind !== 'ok') return endpoints;
  const base = history.value;
  if (base === undefined) return ok(frozenChanges(endpoints.value));
  const outstanding = committed ? ok(new Set<string>()) : await outstandingPaths(cwd);
  if (outstanding.kind !== 'ok') return outstanding;
  const inherited = async (file: string): Promise<Result<boolean, GateFailure>> => {
    if (outstanding.value.has(file)) return ok(false);
    const fromBase = await isInheritedFromBase(cwd, file, base);
    if (fromBase.kind !== 'ok' || !fromBase.value || committed) return fromBase;
    return holdsHeadEntry(cwd, file);
  };
  return ownFrozenChanges(endpoints.value, inherited);
}

function report(full: string, violations: readonly string[]): number {
  const short = full.slice(0, SHORT_SHA_LENGTH);
  if (violations.length > 0) {
    console.error(`frozen paths changed since ${short}:`);
    for (const file of violations) console.error(file);
    return EXIT_VIOLATION;
  }
  console.log(`frozen paths unchanged since ${short}`);
  return EXIT_PASS;
}

async function check(args: readonly string[], cwd: string): Promise<Result<number, GateFailure>> {
  const parsed = parseArgs(args);
  if (parsed === undefined) return refuse(USAGE);
  const full = await resolveCommit(cwd, parsed.sha);
  if (full.kind !== 'ok') return full;
  const outcome = await findings(cwd, full.value, parsed.committed);
  return outcome.kind === 'ok' ? ok(report(full.value, outcome.value)) : outcome;
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await check(args, cwd);
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describeOutcome(outcome));
  return EXIT_ERROR;
}

const entry = argv[1] === undefined ? undefined : await realPath(argv[1]);
if (entry?.kind === 'ok' && entry.value === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}

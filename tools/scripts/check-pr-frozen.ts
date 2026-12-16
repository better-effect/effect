import { argv } from 'node:process';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { outcomeMessage } from '@better-effect/kernel/guards';
import { SHORT_SHA_LENGTH } from '@better-effect/tools-io/git';
import { frozenChanges, readDiffEndpoints } from './frozen-diff.ts';
import {
  EXIT_ERROR,
  historyOf,
  isAncestor,
  isInheritedFromBase,
  knowsCommit,
  mergeBase,
  ownFrozenChanges,
  refuse,
  runAsEntry,
} from './frozen-history.ts';
import type { GateFailure } from './frozen-history.ts';
import { RENAME_FAIL_HEADING, RENAME_PASS_NOTICE, renameRepair } from './frozen-rename.ts';

const RED_SHA_LINE = /^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu;
const ENV_BODY = 'PR_BODY';
const ENV_DRAFT = 'PR_DRAFT';
const ENV_BASE = 'BASE_SHA';

const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const DRAFT_NOTICE = 'draft pull request without RED-SHA: frozen paths are not locked yet';
const NOT_NEEDED_NOTICE = 'no frozen path changed; no RED-SHA needed';
const NEEDS_BASELINE =
  'a ready pull request that changes frozen paths needs a RED-SHA line from RED review';

type Environment = Readonly<Record<string, string | undefined>>;

interface Refusal {
  readonly code: number;
  readonly message: string;
}

function readBaseline(body: string): Result<string | undefined, GateFailure> {
  const shas = new Set(
    Array.from(body.matchAll(RED_SHA_LINE), (match) => String(match[1]).toLowerCase()),
  );
  if (shas.size > 1) {
    return refuse(
      `the pull request body holds different RED-SHA lines (${[...shas].join(', ')}); RED review keeps one`,
    );
  }
  const [sha] = shas;
  return ok(sha);
}

function report(heading: string, files: readonly string[]): number {
  console.log(heading);
  for (const file of [...files].toSorted()) {
    console.log(file);
  }
  return EXIT_VIOLATION;
}

function pass(notice: string): number {
  console.log(notice);
  return EXIT_PASS;
}

async function checkWithoutBaseline(
  cwd: string,
  baseSha: string,
  isDraft: boolean,
): Promise<Result<number, GateFailure>> {
  if (isDraft) return ok(pass(DRAFT_NOTICE));
  const endpoints = await readDiffEndpoints(cwd, [`${baseSha}...HEAD`]);
  if (endpoints.kind !== 'ok') return endpoints;
  const prFrozen = frozenChanges(endpoints.value);
  if (prFrozen.length === 0) return ok(pass(NOT_NEEDED_NOTICE));
  return checkRenameRepair(cwd, baseSha, prFrozen);
}

async function checkRenameRepair(
  cwd: string,
  baseSha: string,
  prFrozen: readonly string[],
): Promise<Result<number, GateFailure>> {
  const from = await mergeBase(cwd, baseSha, 'HEAD');
  if (from.kind !== 'ok') return from;
  const verdict = await renameRepair(cwd, from.value);
  if (verdict.kind !== 'ok') return verdict;
  if (verdict.value === undefined) return ok(report(NEEDS_BASELINE, prFrozen));
  const { names, problems } = verdict.value;
  return ok(
    problems.length === 0
      ? pass(`${RENAME_PASS_NOTICE} (${String(names)} names)`)
      : report(RENAME_FAIL_HEADING, problems),
  );
}

async function verifyBaseline(
  cwd: string,
  redSha: string,
  baseSha: string,
): Promise<Result<Refusal | undefined, GateFailure>> {
  const known = await knowsCommit(cwd, redSha);
  if (known.kind !== 'ok') return known;
  if (!known.value) return ok({ code: EXIT_ERROR, message: `unknown commit ${redSha}` });
  const inHead = await isAncestor(cwd, redSha, 'HEAD');
  if (inHead.kind !== 'ok') return inHead;
  if (!inHead.value) {
    const message = `RED-SHA ${redSha} is not in the history of the pull request head`;
    return ok({ code: EXIT_VIOLATION, message });
  }
  const inBase = await isAncestor(cwd, redSha, baseSha);
  if (inBase.kind !== 'ok') return inBase;
  if (!inBase.value) return ok(undefined);
  const message = `RED-SHA ${redSha} is in the history of the base branch; it must name the RED commit of this pull request`;
  return ok({ code: EXIT_VIOLATION, message });
}

async function checkAgainstBaseline(
  cwd: string,
  redSha: string,
  baseSha: string,
): Promise<Result<number, GateFailure>> {
  const refusal = await verifyBaseline(cwd, redSha, baseSha);
  if (refusal.kind !== 'ok') return refusal;
  if (refusal.value !== undefined) {
    console.log(refusal.value.message);
    return ok(refusal.value.code);
  }
  const history = await historyOf(cwd, redSha, baseSha);
  if (history.kind !== 'ok') return history;
  const endpoints = await readDiffEndpoints(cwd, [redSha, 'HEAD']);
  if (endpoints.kind !== 'ok') return endpoints;
  const violations = await ownFrozenChanges(endpoints.value, async (file) =>
    isInheritedFromBase(cwd, file, history.value),
  );
  if (violations.kind !== 'ok') return violations;
  const short = redSha.slice(0, SHORT_SHA_LENGTH);
  return ok(
    violations.value.length === 0
      ? pass(`frozen paths unchanged since ${short}`)
      : report(`frozen paths changed since ${short}:`, violations.value),
  );
}

async function gate(env: Environment, cwd: string): Promise<Result<number, GateFailure>> {
  const baseSha = env[ENV_BASE];
  if (baseSha === undefined || baseSha === '') {
    return refuse(`${ENV_BASE} is missing; usage: set ${ENV_BODY}, ${ENV_DRAFT} and ${ENV_BASE}`);
  }
  const redSha = readBaseline(env[ENV_BODY] ?? '');
  if (redSha.kind !== 'ok') return redSha;
  return redSha.value === undefined
    ? checkWithoutBaseline(cwd, baseSha, env[ENV_DRAFT] === 'true')
    : checkAgainstBaseline(cwd, redSha.value, baseSha);
}

export async function main(env: Environment, cwd: string): Promise<number> {
  const outcome = await gate(env, cwd);
  if (outcome.kind === 'ok') return outcome.value;
  console.error(outcomeMessage(outcome));
  return EXIT_ERROR;
}

const code = await runAsEntry(argv[1], import.meta.filename, async () =>
  main(process.env, process.cwd()),
);
if (code !== undefined) process.exitCode = code;

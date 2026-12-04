// The `frozen-tests` check of a pull request (AGENTS.md section 3): no frozen path may differ from the
// RED commit that RED review recorded as `RED-SHA:` in the pull request body. The workflow runs the
// copy of this file and of check-tests-frozen.ts from the base branch, so this file imports only
// `node:` modules and `./check-tests-frozen.ts`.
import { realpathSync } from 'node:fs';
import { argv } from 'node:process';
import {
  filterEndpoints,
  frozenChanges,
  historyOf,
  isAncestor,
  isFrozenPath,
  isInheritedFromBase,
  knowsCommit,
  readDiffEndpoints,
} from './check-tests-frozen.ts';

/** The baseline line of a pull request body; every occurrence counts. */
export const RED_SHA_LINE: RegExp = /^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu;
export const ENV_BODY = 'PR_BODY';
export const ENV_DRAFT = 'PR_DRAFT';
export const ENV_BASE = 'BASE_SHA';

const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const EXIT_ERROR = 2;
const SHORT_SHA_LENGTH = 7;
const DRAFT_NOTICE = 'draft pull request without RED-SHA: frozen paths are not locked yet';
const NOT_NEEDED_NOTICE = 'no frozen path changed; no RED-SHA needed';
const NEEDS_BASELINE =
  'a ready pull request that changes frozen paths needs a RED-SHA line from RED review';

type Environment = Readonly<Record<string, string | undefined>>;

interface Refusal {
  readonly code: number;
  readonly message: string;
}

/** The one recorded baseline, lower-cased; two different lines are an error. */
function readBaseline(body: string): string | undefined {
  const shas = new Set(
    Array.from(body.matchAll(RED_SHA_LINE), (match) => String(match[1]).toLowerCase()),
  );
  if (shas.size > 1) {
    throw new Error(
      `the pull request body holds different RED-SHA lines (${[...shas].join(', ')}); RED review keeps one`,
    );
  }
  const [sha] = shas;
  return sha;
}

function report(heading: string, files: readonly string[]): number {
  console.log(heading);
  for (const file of [...files].sort()) {
    console.log(file);
  }
  return EXIT_VIOLATION;
}

function pass(notice: string): number {
  console.log(notice);
  return EXIT_PASS;
}

function checkWithoutBaseline(cwd: string, baseSha: string, isDraft: boolean): number {
  if (isDraft) return pass(DRAFT_NOTICE);
  const prFrozen = frozenChanges(readDiffEndpoints(cwd, [`${baseSha}...HEAD`]));
  return prFrozen.length === 0 ? pass(NOT_NEEDED_NOTICE) : report(NEEDS_BASELINE, prFrozen);
}

/** Why the recorded commit cannot be the baseline of this pull request, if it cannot. */
function verifyBaseline(cwd: string, redSha: string, baseSha: string): Refusal | undefined {
  if (!knowsCommit(cwd, redSha)) {
    return { code: EXIT_ERROR, message: `unknown commit ${redSha}` };
  }
  if (!isAncestor(cwd, redSha, 'HEAD')) {
    const message = `RED-SHA ${redSha} is not in the history of the pull request head`;
    return { code: EXIT_VIOLATION, message };
  }
  // The base branch only receives squash merges, so a RED commit of this pull request is never in it.
  if (isAncestor(cwd, redSha, baseSha)) {
    const message = `RED-SHA ${redSha} is in the history of the base branch; it must name the RED commit of this pull request`;
    return { code: EXIT_VIOLATION, message };
  }
  return undefined;
}

function checkAgainstBaseline(cwd: string, redSha: string, baseSha: string): number {
  const refusal = verifyBaseline(cwd, redSha, baseSha);
  if (refusal !== undefined) {
    console.log(refusal.message);
    return refusal.code;
  }
  const history = historyOf(cwd, redSha, baseSha);
  const isOwn = (file: string): boolean =>
    !isFrozenPath(file) || !isInheritedFromBase(cwd, file, history);
  const violations = frozenChanges(
    filterEndpoints(readDiffEndpoints(cwd, [redSha, 'HEAD']), isOwn),
  );
  const short = redSha.slice(0, SHORT_SHA_LENGTH);
  return violations.length === 0
    ? pass(`frozen paths unchanged since ${short}`)
    : report(`frozen paths changed since ${short}:`, violations);
}

function gate(env: Environment, cwd: string): number {
  const baseSha = env[ENV_BASE];
  if (baseSha === undefined || baseSha === '') {
    console.error(`${ENV_BASE} is missing; usage: set ${ENV_BODY}, ${ENV_DRAFT} and ${ENV_BASE}`);
    return EXIT_ERROR;
  }
  const redSha = readBaseline(env[ENV_BODY] ?? '');
  return redSha === undefined
    ? checkWithoutBaseline(cwd, baseSha, env[ENV_DRAFT] === 'true')
    : checkAgainstBaseline(cwd, redSha, baseSha);
}

/** Exit code 0 passes, 1 is a violation, 2 means the gate could not decide. */
export function main(env: Environment, cwd: string): Promise<number> {
  try {
    return Promise.resolve(gate(env, cwd));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return Promise.resolve(EXIT_ERROR);
  }
}

// The real path: through a linked folder a plain comparison would skip the gate and exit 0.
if (argv[1] !== undefined && realpathSync(argv[1]) === import.meta.filename) {
  process.exitCode = await main(process.env, process.cwd());
}

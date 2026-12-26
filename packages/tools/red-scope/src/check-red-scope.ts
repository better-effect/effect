import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { outcomeMessage } from '@better-effect/kernel/guards';
import { readText } from '@better-effect/tools-io';
import { git, SHORT_SHA_LENGTH } from '@better-effect/tools-io/git';
import { getJson } from '@better-effect/tools-io/github-io';
import { knowsCommit, mergeBase, refuse } from './commits.ts';
import type { GateFailure } from './commits.ts';
import { isFrozenPath, nulPaths } from './frozen-paths.ts';
import {
  generatedAttributes,
  isGenerated,
  keepWhere,
  oneLineAdditions,
} from './red-scope-exemptions.ts';
import { branchCommits, isOwnerPassFile, ownershipOf } from './red-scope-history.ts';
import type { Commit } from './red-scope-history.ts';
import { approvedRedFiles, botsOfConfig, targetOf } from './red-scope-plan.ts';
import type { ApprovedPlan, PlanEvidenceError } from './red-scope-plan.ts';
import {
  isSourcePath,
  isToolScript,
  stubShapeFindings,
  stubShapeMessage,
} from './red-scope-stubs.ts';
import type { RedScopeSettings } from './settings.ts';

export const DEFAULT_BASE_REF = 'origin/main';
export const EXIT_PASS = 0;
export const EXIT_ERROR = 2;
export const USAGE = 'usage: node main.ts --config <file> [<red-sha>]';

const ENV_BODY = 'PR_BODY';
const ENV_BASE = 'RED_SCOPE_BASE';
const EXIT_VIOLATION = 1;
const NOT_CHECKED = 'no RED-SHA line: RED scope is not checked';
const OUTSIDE_HEADING = 'RED scope (Q42, Q43): files outside RED scope since ';
const IN_SCOPE_HEADING = 'RED scope (Q42, Q43): all files changed since ';
const GREEN_HEADING = 'RED scope (Q42, Q43): GREEN commits on the branch: ';
const NOTE_PREFIX = 'RED scope (DL-423): the approved red-files list was not read: ';
const ALLOWED_HEADING = 'RED scope (DL-423): allowed by the approved red-files list of #';

function parseBaseline(body: string): Result<string | undefined, GateFailure> {
  const shas = new Set(
    Array.from(body.matchAll(/^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu), (match) =>
      String(match[1]).toLowerCase(),
    ),
  );
  if (shas.size > 1) {
    return refuse(
      `the pull request body holds different RED-SHA lines (${[...shas].join(', ')}); RED review keeps one`,
    );
  }
  const [sha] = shas;
  return ok(sha);
}

function isChangeset(file: string): boolean {
  return /^\.changeset\/[^/]+\.md$/u.test(file);
}

export function isRedScopePath(file: string, settings: RedScopeSettings): boolean {
  return (
    isFrozenPath(file, settings) ||
    isSourcePath(file, settings) ||
    isToolScript(file, settings) ||
    isChangeset(file)
  );
}

interface Refs {
  readonly base: string;
  readonly fork: string;
  readonly red: string;
}

async function greenCommits(
  cwd: string,
  fork: string,
  red: string,
): Promise<Result<readonly Commit[], GateFailure>> {
  const commits = await branchCommits(cwd, fork, red);
  if (commits.kind !== 'ok') return commits;
  const greens = commits.value.filter((entry) => entry.green).length;
  if (greens === 0) return ok([]);
  console.log(`${GREEN_HEADING}${String(greens)}`);
  return commits;
}

async function outOfScope(
  cwd: string,
  refs: Refs,
  settings: RedScopeSettings,
): Promise<Result<readonly string[], GateFailure>> {
  const { base, fork, red } = refs;
  const changed = await git(cwd, ['diff', '-z', '--no-renames', '--name-only', fork, red, '--']);
  if (changed.kind !== 'ok') return changed;
  const commits = await greenCommits(cwd, fork, red);
  if (commits.kind !== 'ok') return commits;
  const owned = await ownershipOf(cwd, commits.value);
  if (owned.kind !== 'ok') return owned;
  const remaining = nulPaths(changed.value).filter(
    (file) => !isRedScopePath(file, settings) && !owned.value.greenOnly.has(file),
  );
  const marked = await generatedAttributes(cwd, base, remaining);
  if (marked.kind !== 'ok') return marked;
  const notGenerated = remaining.filter((file) => !isGenerated(marked.value.get(file)));
  const additions = await oneLineAdditions(cwd, fork, red, notGenerated);
  if (additions.kind !== 'ok') return additions;
  const rest = notGenerated.filter((file) => !additions.value.has(file));
  const listed = await keepWhere(rest, async (file) => {
    const keepers = owned.value.keepers.get(file) ?? [];
    const exempt = await isOwnerPassFile(cwd, { file, keepers, line: settings.ownerPassLine });
    return exempt.kind === 'ok' ? ok(!exempt.value) : exempt;
  });
  return listed.kind === 'ok' ? ok(listed.value.toSorted()) : listed;
}

function redShaFrom(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Result<string | undefined, GateFailure> {
  if (args.length > 1) return refuse(USAGE);
  const [argument] = args;
  return argument === undefined ? parseBaseline(env[ENV_BODY] ?? '') : ok(argument);
}

function pass(red: string): number {
  console.log(`${IN_SCOPE_HEADING}${red.slice(0, SHORT_SHA_LENGTH)} are in scope`);
  return EXIT_PASS;
}

interface Remaining {
  readonly files: readonly string[];
  readonly issue: number | undefined;
}

function report(red: string, remaining: Remaining, hint: string): number {
  const { files, issue } = remaining;
  console.log(`${OUTSIDE_HEADING}${red.slice(0, SHORT_SHA_LENGTH)}:`);
  for (const file of files) console.log(file);
  console.log(hint);
  if (issue === undefined) return EXIT_VIOLATION;
  for (const file of files) {
    console.log(
      `${file} is not in the approved red-files list of #${String(issue)}; add it to the plan or move it to GREEN`,
    );
  }
  return EXIT_VIOLATION;
}

async function lookupPlan(
  env: Readonly<Record<string, string | undefined>>,
  runnerConfig: string,
): Promise<Result<ApprovedPlan, PlanEvidenceError>> {
  const target = targetOf(env, env[ENV_BODY] ?? '');
  if (target.kind !== 'ok') return target;
  const config = readText(runnerConfig);
  const bots = config.kind === 'ok' ? botsOfConfig(config.value) : [];
  return await approvedRedFiles(getJson, { ...target.value, bots });
}

function applyPlan(
  plan: Result<ApprovedPlan, PlanEvidenceError>,
  files: readonly string[],
): Remaining {
  if (plan.kind !== 'ok') {
    console.log(`${NOTE_PREFIX}${outcomeMessage(plan)}`);
    return { files, issue: undefined };
  }
  const listed = new Set(plan.value.files);
  const allowed = files.filter((file) => listed.has(file));
  if (allowed.length > 0) {
    console.log(`${ALLOWED_HEADING}${String(plan.value.issue)}:`);
    for (const file of allowed) console.log(file);
  }
  return { files: files.filter((file) => !listed.has(file)), issue: plan.value.issue };
}

async function scopeExit(
  env: Readonly<Record<string, string | undefined>>,
  outside: { readonly red: string; readonly files: readonly string[] },
  settings: RedScopeSettings,
): Promise<number> {
  const { red, files } = outside;
  if (files.length === 0) return pass(red);
  const remaining = applyPlan(await lookupPlan(env, settings.runnerConfig), files);
  return remaining.files.length === 0 ? pass(red) : report(red, remaining, settings.hint);
}

async function stubExit(
  cwd: string,
  refs: Refs,
  scope: number,
  settings: RedScopeSettings,
): Promise<Result<number, GateFailure>> {
  const { fork, red } = refs;
  const commits = await branchCommits(cwd, fork, red);
  if (commits.kind !== 'ok') return commits;
  const stubs = await stubShapeFindings(cwd, { fork, red, commits: commits.value }, settings);
  if (stubs.kind !== 'ok') return stubs;
  for (const finding of stubs.value) {
    for (const line of stubShapeMessage(finding, settings.stubGuide)) console.log(line);
  }
  return ok(scope === EXIT_PASS && stubs.value.length === 0 ? EXIT_PASS : EXIT_VIOLATION);
}

async function check(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  settings: RedScopeSettings,
): Promise<Result<number, GateFailure>> {
  const baseline = redShaFrom(args, env);
  if (baseline.kind !== 'ok') return baseline;
  const red = baseline.value;
  if (red === undefined) {
    console.log(NOT_CHECKED);
    return ok(EXIT_PASS);
  }
  const known = await knowsCommit(cwd, red);
  if (known.kind !== 'ok') return known;
  if (!known.value) return refuse(`unknown commit ${red}`);
  const base = env[ENV_BASE] ?? DEFAULT_BASE_REF;
  const fork = await mergeBase(cwd, base, red);
  if (fork.kind !== 'ok') return fork;
  const refs: Refs = { base, fork: fork.value, red };
  const files = await outOfScope(cwd, refs, settings);
  if (files.kind !== 'ok') return files;
  const scope = await scopeExit(env, { red, files: files.value }, settings);
  return stubExit(cwd, refs, scope, settings);
}

export async function main(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
  settings: RedScopeSettings,
): Promise<number> {
  const outcome = await check(args, env, cwd, settings);
  if (outcome.kind === 'ok') return outcome.value;
  console.error(outcomeMessage(outcome));
  return EXIT_ERROR;
}

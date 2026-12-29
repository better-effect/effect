import { readFileSync } from 'node:fs';
import { argv } from 'node:process';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { settleSync } from '@better-effect/kernel';
import { isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { git, SHORT_SHA_LENGTH } from '@better-effect/tools-io/git';
import { getJson } from '@better-effect/tools-io/github-io';
import { isFrozenPath, nulPaths } from './frozen-diff.ts';
import { EXIT_ERROR, knowsCommit, mergeBase, refuse, runAsEntry } from './frozen-history.ts';
import type { GateFailure } from './frozen-history.ts';
import {
  branchCommits,
  isOwnerPassFile,
  ownershipOf,
  withoutRedPhase,
} from './red-scope-history.ts';
import type { Commit } from './red-scope-history.ts';
import { approvedRedFiles, botsOfConfig, targetOf } from './red-scope-plan.ts';
import type { ApprovedPlan, PlanEvidenceError } from './red-scope-plan.ts';
import {
  isSourcePath,
  isToolScript,
  stubShapeFindings,
  stubShapeMessage,
  stubShapeSkipped,
} from './red-scope-stubs.ts';
import type { StubShapeFinding } from './red-scope-stubs.ts';

export const DEFAULT_BASE_REF = 'origin/main';

const RED_SHA_LINE = /^RED-SHA:[ \t]*([0-9a-f]{7,40})[ \t]*\r?$/gimu;
const RUNNER_CONFIG = 'ze-factory/config/ze-factory.json';
const ENV_BODY = 'PR_BODY';
const ENV_BASE = 'RED_SCOPE_BASE';
const EXIT_PASS = 0;
const EXIT_VIOLATION = 1;
const GENERATED_ATTRIBUTE = 'linguist-generated';
const GENERATOR_ATTRIBUTE = 'generator';
const GATE_ATTRIBUTE = 'gate';
const GENERATED_VALUES = new Set(['true', 'set']);
const UNSPECIFIED_VALUES = new Set(['', 'set', 'unset', 'unspecified']);
const USAGE =
  'usage: node --conditions=@better-effect/source tools/scripts/check-red-scope.ts [<red-sha>]';
const HINT =
  'A stub belongs in tools/scripts/*.ts, packages/*/src, packages/tools/*/src or ze-factory/<group>/<name>/src; a generated file needs generator= and gate= in .gitattributes on main; move any other file to GREEN, or ask for the plan to list it.';
const NOT_CHECKED = 'no RED-SHA line: RED scope is not checked';
const OUTSIDE_HEADING = 'RED scope (Q42, Q43): files outside RED scope since ';
const IN_SCOPE_HEADING = 'RED scope (Q42, Q43): all files changed since ';
const GREEN_HEADING = 'RED scope (Q42, Q43): GREEN commits on the branch: ';
const JSON_EXTENSION = '.json';
const NOTE_PREFIX = 'RED scope (DL-423): the approved red-files list was not read: ';
const ALLOWED_HEADING = 'RED scope (DL-423): allowed by the approved red-files list of #';

interface Attributes {
  readonly generated: boolean;
  readonly generator: boolean;
  readonly gate: boolean;
}

function parseBaseline(body: string): Result<string | undefined, GateFailure> {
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

function isChangeset(file: string): boolean {
  return /^\.changeset\/[^/]+\.md$/u.test(file);
}

export function isRedScopePath(file: string): boolean {
  return isFrozenPath(file) || isSourcePath(file) || isToolScript(file) || isChangeset(file);
}

function attributeRecords(output: string): ReadonlyMap<string, Attributes> {
  const fields = output.split('\0');
  const result = new Map<string, Map<string, string>>();
  for (let index = 0; index + 2 < fields.length; index += 3) {
    const file = String(fields[index]);
    const name = String(fields[index + 1]);
    const value = String(fields[index + 2]);
    const values = result.get(file) ?? new Map<string, string>();
    values.set(name, value);
    result.set(file, values);
  }
  return new Map(
    [...result].map(([file, values]) => {
      const generated = GENERATED_VALUES.has(values.get(GENERATED_ATTRIBUTE) ?? '');
      const generator = !UNSPECIFIED_VALUES.has(values.get(GENERATOR_ATTRIBUTE) ?? '');
      const gate = !UNSPECIFIED_VALUES.has(values.get(GATE_ATTRIBUTE) ?? '');
      return [file, { generated, generator, gate }];
    }),
  );
}

async function generatedAttributes(
  cwd: string,
  base: string,
  files: readonly string[],
): Promise<Result<ReadonlyMap<string, Attributes>, GateFailure>> {
  if (files.length === 0) return ok(new Map());
  const input = `${files.join('\0')}\0`;
  const output = await git(
    cwd,
    [
      'check-attr',
      '-z',
      '--stdin',
      '--source',
      base,
      GENERATED_ATTRIBUTE,
      GENERATOR_ATTRIBUTE,
      GATE_ATTRIBUTE,
    ],
    input,
  );
  return output.kind === 'ok' ? ok(attributeRecords(output.value)) : output;
}

function isGenerated(attributes: Attributes | undefined): boolean {
  return (
    attributes !== undefined && attributes.generated && attributes.generator && attributes.gate
  );
}

function numstatRecords(output: string): ReadonlyMap<string, readonly [string, string]> {
  const records = new Map<string, readonly [string, string]>();
  for (const record of output.split('\0').filter((entry) => entry !== '')) {
    const firstTab = record.indexOf('\t');
    const secondTab = record.indexOf('\t', firstTab + 1);
    if (firstTab < 0 || secondTab < 0) continue;
    const added = record.slice(0, firstTab);
    const deleted = record.slice(firstTab + 1, secondTab);
    const file = record.slice(secondTab + 1);
    records.set(file, [added, deleted]);
  }
  return records;
}

function sameJSON(before: unknown, after: unknown): boolean {
  return JSON.stringify(before) === JSON.stringify(after);
}

function childrenOf(value: unknown): ReadonlyMap<string, unknown> | undefined {
  if (Array.isArray(value))
    return new Map(value.map((item: unknown, index) => [String(index), item]));
  return isRecord(value) ? new Map(Object.entries(value)) : undefined;
}

function gainsLastItem(before: unknown, after: unknown): boolean {
  if (Array.isArray(before) && Array.isArray(after) && after.length === before.length + 1) {
    return sameJSON(before, after.slice(0, before.length));
  }
  const oldChildren = childrenOf(before);
  const newChildren = childrenOf(after);
  if (oldChildren === undefined || newChildren === undefined) return false;
  if (!sameJSON([...oldChildren.keys()], [...newChildren.keys()])) return false;
  const changed = [...oldChildren.keys()].filter(
    (key) => !sameJSON(oldChildren.get(key), newChildren.get(key)),
  );
  const [only] = changed;
  return (
    changed.length === 1 &&
    only !== undefined &&
    gainsLastItem(oldChildren.get(only), newChildren.get(only))
  );
}

function isListAppend(beforeText: string, afterText: string): boolean {
  const parsed = settleSync((): { readonly before: unknown; readonly after: unknown } => ({
    before: JSON.parse(beforeText),
    after: JSON.parse(afterText),
  }));
  return parsed.kind === 'ok' && gainsLastItem(parsed.value.before, parsed.value.after);
}

async function keepWhere(
  files: readonly string[],
  test: (file: string) => Promise<Result<boolean, GateFailure>>,
): Promise<Result<readonly string[], GateFailure>> {
  const kept: string[] = [];
  for (const file of files) {
    const verdict = await test(file);
    if (verdict.kind !== 'ok') return verdict;
    if (verdict.value) kept.push(file);
  }
  return ok(kept);
}

async function appendsListEntry(
  cwd: string,
  base: string,
  red: string,
  file: string,
): Promise<Result<boolean, GateFailure>> {
  const before = await git(cwd, ['show', `${base}:${file}`]);
  if (before.kind !== 'ok') return before;
  const after = await git(cwd, ['show', `${red}:${file}`]);
  return after.kind === 'ok' ? ok(isListAppend(before.value, after.value)) : after;
}

async function oneLineAdditions(
  cwd: string,
  base: string,
  red: string,
  files: readonly string[],
): Promise<Result<ReadonlySet<string>, GateFailure>> {
  if (files.length === 0) return ok(new Set());
  const output = await git(cwd, [
    'diff',
    '--no-renames',
    '--diff-filter=M',
    '--numstat',
    '-z',
    base,
    red,
    '--',
    ...files,
  ]);
  if (output.kind !== 'ok') return output;
  const records = [...numstatRecords(output.value)];
  const single = records
    .filter(([, [added, deleted]]) => added === '1' && deleted === '0')
    .map(([file]) => file);
  const listed = records
    .filter(
      ([file, [added, deleted]]) =>
        file.endsWith(JSON_EXTENSION) && added === '2' && deleted === '1',
    )
    .map(([file]) => file);
  const appended = await keepWhere(listed, async (file) => appendsListEntry(cwd, base, red, file));
  return appended.kind === 'ok' ? ok(new Set([...single, ...appended.value])) : appended;
}

interface Refs {
  readonly base: string;
  readonly fork: string;
  readonly red: string;
}

async function outOfScope(
  cwd: string,
  refs: Refs,
  commits: readonly Commit[],
): Promise<Result<readonly string[], GateFailure>> {
  const { base, fork, red } = refs;
  const changed = await git(cwd, ['diff', '-z', '--no-renames', '--name-only', fork, red, '--']);
  if (changed.kind !== 'ok') return changed;
  const owned = await ownershipOf(cwd, commits.some((entry) => entry.green) ? commits : []);
  if (owned.kind !== 'ok') return owned;
  const remaining = nulPaths(changed.value).filter(
    (file) => !isRedScopePath(file) && !owned.value.greenOnly.has(file),
  );
  const marked = await generatedAttributes(cwd, base, remaining);
  if (marked.kind !== 'ok') return marked;
  const notGenerated = remaining.filter((file) => !isGenerated(marked.value.get(file)));
  const additions = await oneLineAdditions(cwd, fork, red, notGenerated);
  if (additions.kind !== 'ok') return additions;
  const rest = notGenerated.filter((file) => !additions.value.has(file));
  const listed = await keepWhere(rest, async (file) => {
    const exempt = await isOwnerPassFile(cwd, file, owned.value.keepers.get(file) ?? []);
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

function report(red: string, files: readonly string[], issue: number | undefined): number {
  console.log(`${OUTSIDE_HEADING}${red.slice(0, SHORT_SHA_LENGTH)}:`);
  for (const file of files) console.log(file);
  console.log(HINT);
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
): Promise<Result<ApprovedPlan, PlanEvidenceError>> {
  const target = targetOf(env, env[ENV_BODY] ?? '');
  if (target.kind !== 'ok') return target;
  const config = settleSync(() => readFileSync(RUNNER_CONFIG, 'utf8'));
  const bots = config.kind === 'ok' ? botsOfConfig(config.value) : [];
  return await approvedRedFiles(getJson, { ...target.value, bots });
}

interface Remaining {
  readonly files: readonly string[];
  readonly issue: number | undefined;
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

function scopeExit(
  red: string,
  files: readonly string[],
  plan: Result<ApprovedPlan, PlanEvidenceError> | undefined,
): number {
  const remaining = plan === undefined ? { files, issue: undefined } : applyPlan(plan, files);
  return remaining.files.length === 0 ? pass(red) : report(red, remaining.files, remaining.issue);
}

interface Findings {
  readonly greens: number;
  readonly files: readonly string[];
  readonly stubs: readonly StubShapeFinding[];
}

async function findingsOf(
  cwd: string,
  refs: Refs,
  commits: readonly Commit[],
): Promise<Result<Findings, GateFailure>> {
  const files = await outOfScope(cwd, refs, commits);
  if (files.kind !== 'ok') return files;
  const stubs = await stubShapeFindings(cwd, refs.fork, refs.red, commits);
  if (stubs.kind !== 'ok') return stubs;
  const greens = commits.filter((entry) => entry.green).length;
  return ok({ greens, files: files.value, stubs: stubs.value });
}

function needsPlan(found: Findings, commits: readonly Commit[]): boolean {
  if (found.files.length > 0) return true;
  return found.stubs.length > 0 && commits.some((entry) => entry.implementation);
}

function verdictOf(
  red: string,
  found: Findings,
  plan: Result<ApprovedPlan, PlanEvidenceError> | undefined,
): number {
  if (found.greens > 0) console.log(`${GREEN_HEADING}${String(found.greens)}`);
  const scope = scopeExit(red, found.files, plan);
  if (found.greens > 0) console.log(stubShapeSkipped(red));
  for (const finding of found.stubs) {
    for (const line of stubShapeMessage(finding)) console.log(line);
  }
  return scope === EXIT_PASS && found.stubs.length === 0 ? EXIT_PASS : EXIT_VIOLATION;
}

interface Run {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly refs: Refs;
}

async function judge(run: Run): Promise<Result<number, GateFailure>> {
  const { cwd, env, refs } = run;
  const commits = await branchCommits(cwd, refs.fork, refs.red);
  if (commits.kind !== 'ok') return commits;
  const found = await findingsOf(cwd, refs, commits.value);
  if (found.kind !== 'ok') return found;
  if (!needsPlan(found.value, commits.value)) {
    return ok(verdictOf(refs.red, found.value, undefined));
  }
  const plan = await lookupPlan(env);
  if (plan.kind !== 'ok' || !plan.value.noRedFiles) {
    return ok(verdictOf(refs.red, found.value, plan));
  }
  const again = await findingsOf(cwd, refs, withoutRedPhase(commits.value));
  return again.kind === 'ok' ? ok(verdictOf(refs.red, again.value, plan)) : again;
}

async function check(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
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
  return judge({ cwd, env, refs: { base, fork: fork.value, red } });
}

export async function main(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Promise<number> {
  const outcome = await check(args, env, cwd);
  if (outcome.kind === 'ok') return outcome.value;
  console.error(outcomeMessage(outcome));
  return EXIT_ERROR;
}

const code = await runAsEntry(argv[1], import.meta.filename, async () =>
  main(argv.slice(2), process.env, process.cwd()),
);
if (code !== undefined) process.exitCode = code;

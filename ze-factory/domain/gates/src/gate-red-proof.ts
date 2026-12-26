import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GateFinding } from '@better-effect/zf-model';
import { changedFilesOf, projectRootsOf } from './gate-affected.ts';
import { toolFault } from './gate-fault.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { redBuilds } from './gate-red-builds.ts';
import type { SpecPlace } from './gate-red-builds.ts';
import { caseVerdictOf, mainTextOf } from './gate-red-cases.ts';
import type { Place as CasePlace } from './gate-red-cases.ts';
import type { ReportFailure, ReportRead } from './gate-rstest-report.ts';
import { E2E_CONFIG, rstestRun } from './gate-rstest-run.ts';
import type { RstestRead } from './gate-rstest-run.ts';
import type { Gate } from './gate-run.ts';
import { titleFindings } from './gate-red-titles.ts';
import type { SpecFailure } from './gate-spec-parse.ts';
import type { Step } from './gate-types.ts';
import { MARKERS_FILE, disputeStands, runMarkersOf, savedText } from './run-markers.ts';

export const RED_SPEC_FILE_LIMIT = 200;
export const RED_COMMAND_FILE_LIMIT = 50;
const SPEC_END = '.spec.ts';
const E2E_END = '.e2e.spec.ts';
const WORKER_START = 'Worker did not start within';
const SAFE_SPEC: Readonly<RegExp> = Object.freeze(/^[\w@+][\w@+.-]*(?:\/[\w@+][\w@+.-]*)*$/u);

export type ProofGate = 'preflight' | 'red-proof';

interface Group {
  readonly root: string;
  readonly paths: readonly string[];
  readonly config?: string | undefined;
}

export type Failed = readonly [ReportFailure, string];

function rootOf(spec: string, roots: readonly string[]): string | undefined {
  return roots
    .filter((one) => spec.startsWith(`${one}/`))
    .toSorted((a, b) => b.length - a.length)
    .at(0);
}

function chunked(group: Group): readonly Group[] {
  const { paths } = group;
  const count = Math.ceil(paths.length / RED_COMMAND_FILE_LIMIT);
  return Array.from({ length: count }, (_, at) => ({
    ...group,
    paths: paths.slice(at * RED_COMMAND_FILE_LIMIT, (at + 1) * RED_COMMAND_FILE_LIMIT),
  }));
}

function groupsOf(specs: readonly string[], roots: readonly string[]): readonly Group[] | string {
  const found = new Map<string, string[]>();
  for (const spec of specs) {
    const root = rootOf(spec, roots);
    if (root === undefined) return spec;
    found.set(root, [...(found.get(root) ?? []), spec.slice(root.length + 1)]);
  }
  return [...found.entries()].map(([root, paths]) => ({ root, paths }));
}

function e2eSplit(g: Gate, group: Group): Op<readonly Group[]> {
  return op('gate-red-proof-e2e')(async (ctx) => {
    const e2e = group.paths.filter((one) => one.endsWith(E2E_END));
    if (e2e.length === 0) return [group];
    if (!(await ctx.use(g.d.exists(path.join(g.i.worktree, group.root, E2E_CONFIG))))) {
      return [group];
    }
    const rest = group.paths.filter((one) => !one.endsWith(E2E_END));
    const plain = rest.length === 0 ? [] : [{ root: group.root, paths: rest }];
    return [...plain, { root: group.root, paths: e2e, config: E2E_CONFIG }];
  });
}

function configured(g: Gate, gate: ProofGate, groups: readonly Group[]): Op<readonly Group[]> {
  return op('gate-red-proof-configs')(async (ctx) => {
    if (gate === 'preflight') return groups.flatMap(chunked);
    const split: Group[] = [];
    for (const group of groups) split.push(...(await ctx.use(e2eSplit(g, group))));
    return split.flatMap(chunked);
  });
}

function folderOf(failure: ReportFailure, repoPath: string, root: string): string | undefined {
  return repoPath.endsWith(`/${failure.path}`)
    ? path.join(root, repoPath.slice(0, -failure.path.length - 1))
    : undefined;
}

function asSpec(failure: ReportFailure, repoPath: string, folder: string | undefined): SpecFailure {
  const { title, types, messages, files } = failure;
  return {
    path: failure.path,
    repoPath,
    folder,
    task: undefined,
    onlyTimeouts: false,
    cases: [{ title, types, messages, files }],
  };
}

interface Ran {
  readonly failures: readonly Failed[];
  readonly unlisted: readonly string[];
  readonly fault: string | undefined;
}

interface Place {
  readonly rstest: string;
  readonly group: Group;
  readonly cwd: string;
  readonly name: string;
  readonly gate: ProofGate;
}

interface Lane {
  readonly gate?: string;
  readonly follows?: boolean;
  readonly config?: string | undefined;
}

function laneOf(place: Place): Lane {
  if (place.gate === 'preflight') return {};
  return { gate: place.gate, follows: false, config: place.group.config };
}

function loneRun(g: Gate, place: Place, spec: string): Op<RstestRead> {
  return op('gate-red-proof-lone')(async (ctx) => {
    const { rstest, cwd, name } = place;
    const lane = laneOf(place);
    const first = await ctx.use(rstestRun(g, { name, rstest, cwd, paths: [spec], ...lane }));
    if (first.kind === 'fault' || first.read.counts?.testFiles !== 0) return first;
    if (lane.config !== undefined) return first;
    const config = path.join(cwd, E2E_CONFIG);
    if (!(await ctx.use(g.d.exists(config)))) return first;
    return ctx.use(rstestRun(g, { name, rstest, cwd, paths: [spec], ...lane, config: E2E_CONFIG }));
  });
}

function runGroup(g: Gate, place: Place): Op<Ran> {
  return op('gate-red-proof-group')(async (ctx) => {
    const { group, rstest, cwd, name } = place;
    const lane = laneOf(place);
    const all = await ctx.use(rstestRun(g, { name, rstest, cwd, paths: group.paths, ...lane }));
    if (all.kind === 'fault') return { failures: [], unlisted: [], fault: all.why };
    const failed = (read: ReportRead): Failed[] =>
      read.failures.map((one): Failed => [one, `${group.root}/${one.path}`]);
    const failures = failed(all.read);
    if (all.read.counts?.testFiles === group.paths.length) {
      return { failures, unlisted: [], fault: undefined };
    }
    const named = new Set(all.read.failures.map((one) => one.path));
    const unlisted: string[] = [];
    const rest = group.paths.filter((one) => !named.has(one));
    for (const [at, spec] of rest.entries()) {
      const lone = await ctx.use(loneRun(g, { ...place, name: `${name}-${String(at + 1)}` }, spec));
      if (lone.kind === 'fault') return { failures, unlisted, fault: lone.why };
      failures.push(...failed(lone.read));
      if (lone.read.counts?.testFiles === 0) unlisted.push(`${group.root}/${spec}`);
    }
    return { failures, unlisted, fault: undefined };
  });
}

interface Judged {
  readonly red: number;
  readonly findings: readonly GateFinding[];
  readonly fault: string | undefined;
}

const RED_KINDS: readonly string[] = Object.freeze(['red', 'load-stub', 'old-stub']);

type Timed = 'none' | 'case' | 'worker';

export function timedOf(failure: ReportFailure, gate: ProofGate): Timed {
  if (gate === 'preflight' || !failure.timeout) return 'none';
  return failure.messages.some((one) => one.trim().startsWith(WORKER_START)) ? 'worker' : 'case';
}

function timeoutFinding(failure: ReportFailure, repoPath: string): GateFinding {
  const what = `The RED case ${failure.title ?? '(the file)'} of ${repoPath} timed out. A timeout is no RED failure: a RED case must fail fast on a stub of the plan or on an assertion.`;
  return findingOf(what);
}

interface Judging {
  readonly place: CasePlace;
  readonly gate: ProofGate;
}

function judge(g: Gate, failures: readonly Failed[], how: Judging): Op<Judged> {
  return op('gate-red-proof-judge')(async (ctx) => {
    let red = 0;
    const findings: GateFinding[] = [];
    for (const [failure, repoPath] of failures) {
      const timed = timedOf(failure, how.gate);
      if (timed === 'worker') {
        return { red, findings, fault: `the rstest worker of ${repoPath} did not start` };
      }
      if (timed === 'case') {
        findings.push(timeoutFinding(failure, repoPath));
        continue;
      }
      const folder =
        g.i.commands.exactJudge === true ? folderOf(failure, repoPath, how.place.root) : undefined;
      const spec = asSpec(failure, repoPath, folder);
      const main = await ctx.use(mainTextOf(g, spec));
      if (main === undefined) {
        const fault = `the spec ${repoPath} cannot be read on origin/main`;
        return { red, findings, fault };
      }
      const [first] = spec.cases;
      if (first === undefined) continue;
      const verdict = caseVerdictOf(first, main, spec, how.place);
      if (RED_KINDS.includes(verdict.kind)) red += 1;
      if (verdict.kind === 'load-error' || verdict.kind === 'old-fault') {
        findings.push(findingOf(verdict.text));
      }
    }
    return { red, findings, fault: undefined };
  });
}

function limitFinding(gate: ProofGate, count: number): Step {
  const what = `RED changes ${String(count)} spec files; the limit is ${String(RED_SPEC_FILE_LIMIT)}`;
  return findingsFollowUp(gate, [findingOf(what)]);
}

const NO_SPEC =
  'expectedRedFailures is true, but the RED commits change no spec file. Add the RED specs, or write the result with expectedRedFailures false.';

interface Runs {
  readonly failures: readonly Failed[];
  readonly unlisted: readonly string[];
  readonly fault: string | undefined;
}

function runGroups(
  g: Gate,
  rstest: string,
  how: { gate: ProofGate; groups: readonly Group[] },
): Op<Runs> {
  return op('gate-red-proof-runs')(async (ctx) => {
    const failures: Failed[] = [];
    const unlisted: string[] = [];
    let index = 0;
    for (const group of how.groups) {
      index += 1;
      const ran = await ctx.use(
        runGroup(g, {
          rstest,
          group,
          cwd: path.join(g.i.worktree, group.root),
          name: `red-proof-${String(index)}`,
          gate: how.gate,
        }),
      );
      if (ran.fault !== undefined) return { failures, unlisted, fault: ran.fault };
      failures.push(...ran.failures);
      unlisted.push(...ran.unlisted);
    }
    return { failures, unlisted, fault: undefined };
  });
}

const REPAIR_NOTE =
  'red-proof: no new case fails; the specs are the repair of an accepted dispute, so that is right';

function repairs(g: Gate): Op<boolean> {
  return op('gate-red-proof-repair')(async (ctx) => {
    if (g.i.disputeAccepted === true) return true;
    const text = await ctx.use(savedText(g.d, g.i.runDir, MARKERS_FILE));
    return disputeStands(runMarkersOf(text ?? ''));
  });
}

function verdictOf(
  gate: ProofGate,
  judged: Judged,
  specs: readonly string[],
  repair: boolean,
): Step {
  if (judged.fault !== undefined) return toolFault(gate, judged.fault);
  if (judged.findings.length > 0) return findingsFollowUp(gate, judged.findings);
  if (judged.red > 0) return { kind: 'ok' };
  if (repair) return { kind: 'ok', notes: [REPAIR_NOTE], unjudged: true };
  const what = `The RED specs pass on the stubs or fail only in old cases: ${specs.join(', ')}. A RED case must fail on a stub of the plan.`;
  return findingsFollowUp(gate, [findingOf(what)]);
}

export interface RanSpecs {
  readonly kind: 'ran';
  readonly specs: readonly string[];
  readonly changed: ReadonlySet<string>;
  readonly failures: readonly Failed[];
}

export type Collected =
  | { readonly kind: 'step'; readonly step: Step }
  | { readonly kind: 'no-spec' }
  | RanSpecs;

function stepOf(step: Step): Collected {
  return { kind: 'step', step };
}

function unsafeOf(gate: ProofGate, specs: readonly string[]): Step | undefined {
  if (gate === 'preflight') return undefined;
  const unsafe = specs.filter((spec) => !SAFE_SPEC.test(spec) || spec.split('/').includes('..'));
  if (unsafe.length === 0) return undefined;
  const what = `The gate passes no spec path with a space, a quote or another sign outside letters, digits and @ + . _ - / to a command: ${unsafe.join(', ')}. Rename the spec.`;
  return findingsFollowUp(gate, [findingOf(what)]);
}

function groupsFor(
  g: Gate,
  gate: ProofGate,
  specs: readonly string[],
): Op<readonly Group[] | Step> {
  return op('gate-red-proof-groups')(async (ctx) => {
    const roots = [...(await ctx.use(projectRootsOf(g))).values()];
    const groups = groupsOf(specs, roots);
    if (typeof groups === 'string') {
      return toolFault(gate, `the spec ${groups} is under no project root`);
    }
    return ctx.use(configured(g, gate, groups));
  });
}

interface Listed {
  readonly kind: 'listed';
  readonly specs: readonly string[];
  readonly changed: ReadonlySet<string>;
}

function keptSpecs(g: Gate, specs: readonly string[]): Op<readonly string[]> {
  return op('gate-red-proof-kept')(async (ctx) => {
    if (g.i.commands.exactJudge !== true) return specs;
    const kept: string[] = [];
    for (const spec of specs) {
      if (await ctx.use(g.d.exists(path.join(g.i.worktree, spec)))) kept.push(spec);
    }
    return kept;
  });
}

function changedSpecsOf(g: Gate, gate: ProofGate): Op<Collected | Listed> {
  return op('gate-red-proof-specs')(async (ctx) => {
    const changed = await ctx.use(changedFilesOf(g));
    if (changed === undefined) {
      return stepOf(toolFault(gate, 'the changed files of the RED commits cannot be read'));
    }
    const named = [...changed].filter((file) => file.endsWith(SPEC_END));
    const specs = await ctx.use(keptSpecs(g, named));
    if (specs.length === 0) return { kind: 'no-spec' };
    if (specs.length > RED_SPEC_FILE_LIMIT) return stepOf(limitFinding(gate, specs.length));
    const unsafe = unsafeOf(gate, specs);
    return unsafe === undefined ? { kind: 'listed', specs, changed } : stepOf(unsafe);
  });
}

function ranOf(g: Gate, gate: ProofGate, groups: readonly Group[]): Op<Runs | Step> {
  return op('gate-red-proof-ran')(async (ctx) => {
    const rstest = `${g.i.mainClone}/node_modules/@rstest/core/bin/rstest.js`;
    if (!(await ctx.use(g.d.exists(rstest)))) {
      return toolFault(gate, `the main clone has no ${rstest}; install the main clone`);
    }
    const runs = await ctx.use(runGroups(g, rstest, { gate, groups }));
    if (runs.fault !== undefined) {
      return toolFault(gate, `the RED specs could not run: ${runs.fault}`);
    }
    if (runs.unlisted.length === 0) return runs;
    const what = `No test config of the package runs ${runs.unlisted.join(', ')}. Move the spec where the test target of its package finds it.`;
    return findingsFollowUp(gate, [findingOf(what)]);
  });
}

function builtFor(g: Gate, gate: ProofGate, groups: readonly Group[]): Op<Step> {
  return op('gate-red-proof-built')(async (ctx) => {
    if (gate === 'preflight') return { kind: 'ok' };
    const places: SpecPlace[] = [];
    for (const [project, root] of await ctx.use(projectRootsOf(g))) {
      for (const { paths, config } of groups.filter((group) => group.root === root)) {
        places.push(...paths.map((spec) => ({ project, spec, config })));
      }
    }
    return ctx.use(redBuilds(g, places));
  });
}

export function changedSpecRuns(g: Gate, gate: ProofGate): Op<Collected> {
  return op('gate-red-proof-collect')(async (ctx) => {
    const listed = await ctx.use(changedSpecsOf(g, gate));
    if (listed.kind !== 'listed') return listed;
    const { specs, changed } = listed;
    const groups = await ctx.use(groupsFor(g, gate, specs));
    if ('kind' in groups) return stepOf(groups);
    const built = await ctx.use(builtFor(g, gate, groups));
    if (built.kind !== 'ok') return stepOf(built);
    const runs = await ctx.use(ranOf(g, gate, groups));
    if ('kind' in runs) return stepOf(runs);
    return { kind: 'ran', specs, changed, failures: runs.failures };
  });
}

interface TitleInput {
  readonly step: Step;
  readonly failures?: readonly Failed[];
}

export function withTitles(g: Gate, specs: readonly string[], input: TitleInput): Op<Step> {
  return op('gate-red-proof-titles')(async (ctx) => {
    const { redCaseJudge } = g.i.commands;
    const { step } = input;
    if (redCaseJudge === undefined || (step.kind !== 'ok' && step.kind !== 'follow-up'))
      return step;
    const failures = step.kind === 'ok' && g.i.frozenSha === undefined ? input.failures : undefined;
    const found = await ctx.use(
      titleFindings(g, { specs, failures, sharedIds: redCaseJudge.sharedIds }),
    );
    if ('kind' in found) return found;
    if (found.length === 0) return step;
    const own = step.kind === 'follow-up' ? step.findings : [];
    return findingsFollowUp('red-proof', [...own, ...found]);
  });
}

export function ranJudged(g: Gate, gate: ProofGate, ran: RanSpecs): Op<Step> {
  return op('gate-red-proof-judged')(async (ctx) => {
    const place = { root: g.i.worktree, touched: ran.changed };
    const judged = await ctx.use(judge(g, ran.failures, { place, gate }));
    const step = verdictOf(gate, judged, ran.specs, await ctx.use(repairs(g)));
    return gate === 'preflight'
      ? step
      : ctx.use(withTitles(g, ran.specs, { step, failures: ran.failures }));
  });
}

export function redProof(g: Gate, gate: ProofGate = 'preflight'): Op<Step> {
  return op('gate-red-proof')(async (ctx) => {
    const collected = await ctx.use(changedSpecRuns(g, gate));
    if (collected.kind === 'step') return collected.step;
    if (collected.kind === 'no-spec') return findingsFollowUp(gate, [findingOf(NO_SPEC)]);
    return ctx.use(ranJudged(g, gate, collected));
  });
}

import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GateFinding } from '@better-effect/zf-model';
import { changedFilesOf, projectRootsOf } from './gate-affected.ts';
import { toolFault } from './gate-fault.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { mainTextOf, redCaseOf } from './gate-red-cases.ts';
import { readReport } from './gate-rstest-report.ts';
import type { ReportFailure } from './gate-rstest-report.ts';
import { runOf } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import type { SpecFailure } from './gate-spec-parse.ts';
import type { Step } from './gate-types.ts';

export const RED_SPEC_FILE_LIMIT = 200;
export const RED_COMMAND_FILE_LIMIT = 50;
const SPEC_END = '.spec.ts';

interface Group {
  readonly root: string;
  readonly paths: readonly string[];
}

type Failed = readonly [ReportFailure, string];

function rootOf(spec: string, roots: readonly string[]): string | undefined {
  return roots
    .filter((one) => spec.startsWith(`${one}/`))
    .toSorted((a, b) => b.length - a.length)
    .at(0);
}

function chunked(root: string, paths: readonly string[]): readonly Group[] {
  const count = Math.ceil(paths.length / RED_COMMAND_FILE_LIMIT);
  return Array.from({ length: count }, (_, at) => ({
    root,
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
  return [...found.entries()].flatMap(([root, paths]) => chunked(root, paths));
}

function asSpec(failure: ReportFailure, repoPath: string): SpecFailure {
  const { title, types, messages, files } = failure;
  return {
    path: failure.path,
    repoPath,
    folder: undefined,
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

function runGroup(
  g: Gate,
  input: { readonly rstest: string; readonly index: number },
  group: Group,
): Op<Ran> {
  return op('gate-red-proof-group')(async (ctx) => {
    const command = ['node', input.rstest, 'run', '--passWithNoTests=false', ...group.paths];
    const ran = await ctx.use(
      runOf(g, `red-proof-${String(input.index)}`, command, {
        heavy: true,
        gate: 'preflight',
        cwd: path.join(g.i.worktree, group.root),
      }),
    );
    if (ran.fault !== undefined) return { failures: [], unlisted: [], fault: ran.fault.message };
    const read = readReport(ran.stdout.split(/\r?\n/u));
    if (read.counts === undefined || !read.complete) {
      const why = `printed no complete report for ${group.paths.join(', ')}`;
      return { failures: [], unlisted: [], fault: why };
    }
    const listed = new Set([...read.failures.map((one) => one.path), ...read.passedPaths]);
    return {
      failures: read.failures.map((one): Failed => [one, `${group.root}/${one.path}`]),
      unlisted: group.paths.filter((one) => !listed.has(one)).map((one) => `${group.root}/${one}`),
      fault: undefined,
    };
  });
}

interface Judged {
  readonly red: number;
  readonly findings: readonly GateFinding[];
  readonly fault: string | undefined;
}

function loadFinding(failure: ReportFailure, repoPath: string): GateFinding {
  const [line = 'no message'] = (failure.messages[0] ?? '').split('\n');
  return findingOf(
    `The RED spec ${repoPath} does not load: ${line.slice(0, 200)}. A compile error or a broken import is no RED failure.`,
  );
}

function judge(g: Gate, failures: readonly Failed[]): Op<Judged> {
  return op('gate-red-proof-judge')(async (ctx) => {
    let red = 0;
    const findings: GateFinding[] = [];
    for (const [failure, repoPath] of failures) {
      const spec = asSpec(failure, repoPath);
      const main = await ctx.use(mainTextOf(g, spec));
      if (main === undefined) {
        const fault = `the spec ${repoPath} cannot be read on origin/main`;
        return { red, findings, fault };
      }
      const [first] = spec.cases;
      const kind = first === undefined ? 'old-case' : redCaseOf(first, main);
      if (kind === 'red') red += 1;
      if (kind === 'load-error') findings.push(loadFinding(failure, repoPath));
    }
    return { red, findings, fault: undefined };
  });
}

function limitFinding(count: number): Step {
  const what = `RED changes ${String(count)} spec files; the limit is ${String(RED_SPEC_FILE_LIMIT)}`;
  return findingsFollowUp('preflight', [findingOf(what)]);
}

const NO_SPEC =
  'expectedRedFailures is true, but the RED commits change no spec file. Add the RED specs, or write the result with expectedRedFailures false.';

interface Runs {
  readonly failures: readonly Failed[];
  readonly unlisted: readonly string[];
  readonly fault: string | undefined;
}

function runGroups(g: Gate, rstest: string, groups: readonly Group[]): Op<Runs> {
  return op('gate-red-proof-runs')(async (ctx) => {
    const failures: Failed[] = [];
    const unlisted: string[] = [];
    let index = 0;
    for (const group of groups) {
      index += 1;
      const ran = await ctx.use(runGroup(g, { rstest, index }, group));
      if (ran.fault !== undefined) return { failures, unlisted, fault: ran.fault };
      failures.push(...ran.failures);
      unlisted.push(...ran.unlisted);
    }
    return { failures, unlisted, fault: undefined };
  });
}

function verdictOf(judged: Judged, specs: readonly string[]): Step {
  if (judged.fault !== undefined) return toolFault('preflight', judged.fault);
  if (judged.findings.length > 0) return findingsFollowUp('preflight', judged.findings);
  if (judged.red > 0) return { kind: 'ok' };
  const what = `The RED specs pass on the stubs or fail only in old cases: ${specs.join(', ')}. A RED case must fail on a stub of the plan.`;
  return findingsFollowUp('preflight', [findingOf(what)]);
}

export function redProof(g: Gate): Op<Step> {
  return op('gate-red-proof')(async (ctx) => {
    const changed = await ctx.use(changedFilesOf(g));
    if (changed === undefined) {
      return toolFault('preflight', 'the changed files of the RED commits cannot be read');
    }
    const specs = [...changed].filter((file) => file.endsWith(SPEC_END));
    if (specs.length === 0) return findingsFollowUp('preflight', [findingOf(NO_SPEC)]);
    if (specs.length > RED_SPEC_FILE_LIMIT) return limitFinding(specs.length);
    const roots = [...(await ctx.use(projectRootsOf(g))).values()];
    const groups = groupsOf(specs, roots);
    if (typeof groups === 'string') {
      return toolFault('preflight', `the spec ${groups} is under no project root`);
    }
    const rstest = `${g.i.mainClone}/node_modules/@rstest/core/bin/rstest.js`;
    if (!(await ctx.use(g.d.exists(rstest)))) {
      return toolFault('preflight', `the main clone has no ${rstest}; install the main clone`);
    }
    const runs = await ctx.use(runGroups(g, rstest, groups));
    if (runs.fault !== undefined) {
      return toolFault('preflight', `the RED specs could not run: ${runs.fault}`);
    }
    if (runs.unlisted.length > 0) {
      const what = `No test config of the package runs ${runs.unlisted.join(', ')}. Move the spec where the test target of its package finds it.`;
      return findingsFollowUp('preflight', [findingOf(what)]);
    }
    return verdictOf(await ctx.use(judge(g, runs.failures)), specs);
  });
}

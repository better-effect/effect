import { sayNewerRules } from './newer-rules.ts';
import type { SeenRuns } from './requeue.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts, JobPlugin } from '@better-effect/zf-job-contract';
import { attempt, isoOf } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import type { CiRunsPort, MergeGroupRun } from '@better-effect/zf-ports';
import { RUNS_READ_MS, countedRunsOf, sharedCausesOf } from './cause-count.ts';
import type { Counted } from './cause-count.ts';
import { causeRows, fileCause, openIssueOf, repairOf } from './cause-issue.ts';
import type { Filed } from './cause-issue.ts';
import { failedKeysOf, lintRulesOf } from './failed-run.ts';
import type { FailedKey } from './failed-run.ts';
import { optionProblems } from './options.ts';
import { isOutsidePull } from './outside-cause.ts';
import type { PullFacts } from './outside-cause.ts';
import { retriesOf, missedOf, notesOf, storedNotes } from './run-notes.ts';
import type { RunNote } from './run-notes.ts';

export const RUNS_PER_PASS = 20;
import { SHA } from './outside-cause.ts';
import { linkEjected } from './link.ts';
import { requeueRepaired } from './requeue.ts';
const FAILED_STEP: readonly string[] = Object.freeze(['failure', 'timed_out']);

interface Read {
  readonly notes: ReadonlyMap<number, RunNote>;
  readonly stopped: boolean;
}

function mergedKeys(keys: readonly FailedKey[]): readonly FailedKey[] {
  const merged = new Map<string, FailedKey>();
  for (const key of keys) {
    const paths = [...(merged.get(key.key)?.paths ?? []), ...key.paths];
    merged.set(key.key, { ...key, paths });
  }
  return [...merged.values()];
}

function factsOf(ports: JobPassPorts, pr: number): Op<PullFacts, JobFault> {
  return op<{ errors: JobFault }>('main-care-pull')(async (ctx) => {
    const { headSha, checks } = await ctx.use(ports.tracker.pull(pr));
    const unknown: PullFacts = { files: undefined, checks };
    if (!SHA.test(headSha)) return unknown;
    if ((await ctx.use(ports.git.revParse(headSha))) === undefined) return unknown;
    const range = `origin/main...${headSha}`;
    const listed = await ctx.use(ports.git.diff(ports.setup.mainClone, range, true));
    return { files: listed.split('\n').filter((file) => file !== ''), checks };
  });
}

function failedStepOf({
  steps,
}: {
  readonly steps: readonly { name: string; conclusion: string }[];
}) {
  return steps.find(({ conclusion }) => FAILED_STEP.includes(conclusion))?.name;
}

function noteOf(ports: JobPassPorts, ci: CiRunsPort, run: MergeGroupRun): Op<RunNote, JobFault> {
  return op<{ errors: JobFault }>('main-care-note')(async (ctx) => {
    const keys: FailedKey[] = [];
    const rules = new Set<string>();
    const jobs = await ctx.use(ci.jobsOf(run.id));
    if (
      jobs.length >= 100 ||
      jobs.some(
        (job) =>
          !job.done ||
          job.steps.length === 0 ||
          job.steps.some(
            (s) =>
              !s.done || ![...FAILED_STEP, 'success', 'skipped', 'neutral'].includes(s.conclusion),
          ) ||
          job.steps.filter((s) => FAILED_STEP.includes(s.conclusion)).length > 1,
      )
    )
      return { id: run.id, keys: [], outside: false };
    for (const job of jobs) {
      const step = failedStepOf(job);
      if (step === undefined) continue;
      const log = await ctx.use(ci.jobLog(job.id));
      for (const rule of lintRulesOf(log)) rules.add(rule);
      keys.push(...failedKeysOf(log, step));
    }
    const merged = mergedKeys(keys);
    if (merged.length === 0) return { id: run.id, keys: [], outside: false, rules: [...rules] };
    const outside = isOutsidePull(merged, await ctx.use(factsOf(ports, run.pull)));
    return {
      id: run.id,
      rules: [...rules],
      keys: merged.map(({ key, kind, task, id, spec }) => ({ key, kind, task, id, spec })),
      outside,
    };
  });
}

function readRuns(
  ports: JobPassPorts,
  pass: JobPass,
  input: { readonly ci: CiRunsPort; readonly failed: readonly MergeGroupRun[] },
): Op<Read, JobFault> {
  return op<{ errors: JobFault }>('main-care-read')(async (ctx) => {
    const value = await ctx.use(ports.store.read());
    const stored = notesOf(value);
    const known = new Set(input.failed.map(({ id }) => id));
    const notes = new Map([...stored].filter(([id]) => known.has(id)));
    const unread = input.failed.filter(({ id }) => !notes.has(id));
    if (unread.length === 0) return { notes, stopped: false };
    if ((await ctx.use(attempt(ports.git.fetch()))).kind !== 'ok') return { notes, stopped: false };
    const before = missedOf(value);
    const waiting = new Map(unread.map((run) => [run.id, run]));
    const missed = new Set([...before].filter((id) => waiting.has(id)));
    const inOrder = [
      ...unread.filter(({ id }) => !before.has(id)),
      ...[...missed].flatMap((id) => waiting.get(id) ?? []),
    ];
    for (const run of inOrder.slice(0, RUNS_PER_PASS)) {
      if (!pass.mayGoOn()) break;
      const note = await ctx.use(attempt(noteOf(ports, input.ci, run)));
      missed.delete(run.id);
      if (note.kind !== 'ok') {
        missed.add(run.id);
        continue;
      }
      notes.set(run.id, note.value);
    }
    await ctx.use(ports.store.write(storedNotes(notes, missed, retriesOf(value))));
    return { notes, stopped: !pass.mayGoOn() };
  });
}

function causesOf(
  ports: JobPassPorts,
  counted: readonly Counted[],
  runs: readonly MergeGroupRun[],
): Op<readonly string[], JobFault> {
  return op<{ errors: JobFault }>('main-care-count')(async (ctx) => {
    if (counted.length === 0) return [];
    const rows = await ctx.use(causeRows(ports));
    const keys = [
      ...new Map(counted.flatMap((each) => each.keys).map((key) => [key.key, key])).values(),
    ];
    const known = new Map(await ctx.use(openIssueOf(ports, rows, keys)));
    const repaired = await ctx.use(repairOf(ports, rows, keys));
    const said: string[] = [];
    for (const cause of sharedCausesOf({ counted, known, repaired, now: ports.clock.now() })) {
      const filed = await ctx.use(fileCause(ports, cause));
      if (filed.kind === 'filed') {
        for (const { key } of cause.keys) known.set(key, known.get(key) ?? filed.number);
      } else if (filed.kind !== 'off') known.set(cause.main.key, filed.number);
      said.push(textOf(filed, cause.main.key, cause.pulls));
    }
    return [
      ...(said.length > 0 ? said : ['no shared cause']),
      ...(await ctx.use(linkEjected(ports, known, { runs, counted }))),
    ];
  });
}

function textOf(filed: Filed, key: string, pulls: readonly number[]): string {
  const listed = pulls.map((pull) => `#${String(pull)}`).join(', ');
  if (filed.kind === 'off') return `no right file-p0 for \`${key}\` (${listed})`;
  const word = { filed: 'filed', said: 'said on', stands: 'already on' }[filed.kind];
  return `${word} #${String(filed.number)}`;
}

function summaryOf(failed: readonly MergeGroupRun[], notes: Read['notes']): string {
  const read = failed.filter(({ id }) => notes.has(id));
  const outside = read.filter(({ id }) => notes.get(id)?.outside === true);
  return `read ${String(read.length)} failed queue runs; ${String(outside.length)} outside their pull request`;
}

const done = (summary: string) => ({ kind: 'done', summary }) as const;

function finished(
  ports: JobPassPorts,
  pass: JobPass,
  seen: SeenRuns,
  lines: readonly string[],
): Op<ReturnType<typeof done>, JobFault> {
  return op<{ errors: JobFault }>('main-care-finish')(async (ctx) => {
    const queued = await ctx.use(requeueRepaired(ports, pass, seen));
    const newer = await ctx.use(sayNewerRules(ports, { pass, seen }));
    return done([...lines, ...queued, ...newer].join('; '));
  });
}
type Fetch = ReturnType<JobPassPorts['git']['fetch']>;
function sharedFetch(ports: JobPassPorts): JobPassPorts {
  let result: ReturnType<Fetch> | undefined;
  const fetch = (): Fetch => async (env, context) => (result ??= ports.git.fetch()(env, context));
  return { ...ports, git: { ...ports.git, fetch } };
}
function mainCarePass(input: JobPassPorts, pass: JobPass): Op<ReturnType<typeof done>, JobFault> {
  return op<{ errors: JobFault }>('main-care-pass')(async (ctx) => {
    const ports = sharedFetch(input);
    const now = ports.clock.now();
    const since = isoOf(now - RUNS_READ_MS);
    const runs = await ctx.use(mayOf(ports.tracker).mergeGroupRuns(since));
    const failed = runs
      .filter((run) => run.state === 'failed')
      .toSorted((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    const withoutLogs = (summary: string) =>
      finished(ports, pass, { runs, notes: new Map() }, [summary]);
    if (failed.length === 0) return ctx.use(withoutLogs('no failed queue run'));
    const ci = ports.tracker.ciRuns;
    if (ci === undefined)
      return ctx.use(withoutLogs('the tracker has no CI runs, so no log was read'));
    const { notes, stopped } = await ctx.use(readRuns(ports, pass, { ci, failed }));
    const summary = summaryOf(failed, notes);
    if (stopped) return done(`${summary}; the time of the pass is over`);
    const said = await ctx.use(causesOf(ports, countedRunsOf({ runs, notes, now }), runs));
    return ctx.use(
      finished(ports, pass, { runs, notes }, [
        summary,
        ...(said.length > 0 ? said : ['no shared cause']),
      ]),
    );
  });
}

export const mainCareJob: JobPlugin = Object.freeze({
  name: 'main-care',
  fallbackMinutes: 10,
  optionProblems,
  prepare: mainCarePass,
});
